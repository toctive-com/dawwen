// SPDX-License-Identifier: AGPL-3.0-only
// `WhenSpec` v1 (03-ai §5.4.1): what was said about a date or a time, as lexical facts only. The model never decides
// which date a phrase means; `resolveEgyptianExpression` computes it. Extending the type bumps `v` and the prompts.
import { z } from 'zod';
import { normalizeArabic } from '../text/normalize.js';
import { daysInMonth } from './zone.js';

export const whenWeekdaySchema = z.enum(['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri']);
export type WhenWeekday = z.infer<typeof whenWeekdaySchema>;

export const partOfDaySchema = z.enum([
  'early_morning',
  'morning',
  'noon',
  'afternoon',
  'evening',
  'night',
  'late_night',
  'midnight',
  'work_end',
  'fajr',
  'dhuhr',
  'asr',
  'maghrib',
  'isha',
  'before_fajr',
  'before_dhuhr',
  'before_asr',
  'before_maghrib',
  'before_isha',
  'after_fajr',
  'after_dhuhr',
  'after_asr',
  'after_maghrib',
  'after_isha',
  // Friday prayer
  'jumuah',
  'after_jumuah',
  // Ramadan
  'suhoor',
  'before_iftar',
  'iftar',
  'after_iftar',
  'taraweeh',
  'after_taraweeh',
]);
export type PartOfDay = z.infer<typeof partOfDaySchema>;

const int = z.number().int();
const monthPartSchema = z.enum(['start', 'mid', 'end']);

export const whenPointSchema = z.object({
  /** Verbatim substring of the input for this point. */
  raw: z.string(),
  anchor: z.enum([
    'none',
    'now',
    'today',
    'tomorrow',
    'day_after_tomorrow',
    'yesterday',
    'weekday',
    'week',
    'month',
    'date',
    'hijri_event',
  ]),
  weekday: whenWeekdaySchema.nullable(),
  /**
   * Lexical qualifier only: plain = «الخميس» · this = «الخميس ده / الأسبوع ده» · next = «الجاي / اللي جاي / next» ·
   * after_next = «اللي بعد الجاي» · last = «اللي فات».
   */
  qualifier: z.enum(['plain', 'this', 'next', 'after_next', 'last']).nullable(),
  /** أول / آخر الأسبوع */
  week_part: z.enum(['start', 'end']).nullable(),
  /** أول / نص / آخر الشهر */
  month_part: monthPartSchema.nullable(),
  date: z
    .object({
      day: int.nullable(),
      month: int.nullable(),
      year: int.nullable(),
      calendar: z.enum(['gregorian', 'hijri']),
    })
    .nullable(),
  /** 'eid' is an unqualified «العيد». */
  hijri_event: z
    .enum([
      'ramadan',
      'ramadan_start',
      'ramadan_last_ten',
      'ramadan_end',
      'eid',
      'eid_fitr',
      'eid_adha',
    ])
    .nullable(),
  /** Signed, applied to the anchor: «قبل رمضان بأسبوع» is `weeks: -1`. */
  offset: z.object({ minutes: int, hours: int, days: int, weeks: int, months: int }).nullable(),
  part_of_day: partOfDaySchema.nullable(),
  /** A hint: the spoken-time parser re-reads `raw` and wins when it matches (T2.4-04). */
  time: z.object({ hour: int, minute: int, clock: z.enum(['12h_spoken', '24h']) }).nullable(),
});
export type WhenPoint = z.infer<typeof whenPointSchema>;

export const whenSpecSchema = whenPointSchema.extend({
  v: z.literal(1),
  /** «لازم أخلص قبل الخميس» = due · «عندي ميتنج الخميس» = start · «فكرني» = remind · a time log = log. */
  role: z.enum(['due', 'start', 'remind', 'log']),
  relation: z.enum(['on', 'before', 'by', 'after', 'range']),
  /** Only with relation 'range'. */
  range_end: whenPointSchema.nullable(),
  recurrence: z
    .object({
      freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
      interval: int,
      byday: z.array(whenWeekdaySchema),
      /** -1 is the last day of the month. */
      bymonthday: int.nullable(),
      month_part: monthPartSchema.nullable(),
    })
    .nullable(),
  fuzzy: z.enum(['asap', 'soon', 'coming_period']).nullable(),
  /** The model's signal only: the resolver computes ambiguity itself (03-ai §5.4.3 compares the two). */
  ambiguity_hint: z.enum(['none', 'near_weekday', 'bare_hour', 'which_eid', 'past_date', 'other']),
});
export type WhenSpec = z.infer<typeof whenSpecSchema>;

/** Why a spec is refused before any rule runs: 03-ai §5.4.3 trigger 1, so `extract.datetime` re-parses it. */
export type WhenSpecIssue =
  /** Not a `WhenSpec` v1 at all. */
  | 'schema'
  | 'empty_raw'
  | 'raw_not_found'
  | 'weekday_without_weekday_anchor'
  | 'weekday_anchor_without_weekday'
  | 'hijri_event_mismatch'
  | 'date_mismatch'
  | 'date_out_of_range'
  | 'week_part_without_week'
  | 'month_part_without_month'
  | 'weekday_with_month_part'
  | 'offset_without_anchor'
  | 'time_out_of_range'
  | 'range_without_end'
  /** A range whose end date, with its year, falls before its start (found by the resolver, which knows `now`). */
  | 'range_end_before_start'
  | 'end_without_range'
  | 'fuzzy_with_date'
  | 'recurrence_out_of_range';

/** The years a spoken date may name, inclusive (four digits, so the wire text `D/M/Y` holds them). */
const GREGORIAN_YEARS = [1900, 2199] as const;
const HIJRI_YEARS = [1300, 1599] as const;

const inRange = (value: number | null, min: number, max: number) =>
  value === null || (value >= min && value <= max);

function pointIssues(point: WhenPoint, where: 'start' | 'end'): WhenSpecIssue[] {
  const issues: WhenSpecIssue[] = [];
  // The end of a range may be only a time, as in «من ٣ لـ٥», whose `raw` names the whole range.
  if (where === 'start' && point.raw.trim() === '') issues.push('empty_raw');
  if (point.weekday !== null && point.anchor !== 'weekday')
    issues.push('weekday_without_weekday_anchor');
  if (point.anchor === 'weekday' && point.weekday === null)
    issues.push('weekday_anchor_without_weekday');
  if ((point.hijri_event !== null) !== (point.anchor === 'hijri_event'))
    issues.push('hijri_event_mismatch');
  if ((point.date !== null) !== (point.anchor === 'date')) issues.push('date_mismatch');
  if (point.date) {
    const { day, month, calendar } = point.date;
    const fits = inRange(day, 1, calendar === 'hijri' ? 30 : 31) && inRange(month, 1, 12);
    // A year is two digits («15/3/27») or a plausible one: «202» is a slip, not the year 202. A Gregorian date with
    // its year must exist: «31/2/2027» is no day; without a year, 29/2 waits for a leap year.
    const year = point.date.year;
    const [first, last] = calendar === 'hijri' ? HIJRI_YEARS : GREGORIAN_YEARS;
    const yearFits = year === null || inRange(year, 0, 99) || inRange(year, first, last);
    const exists =
      calendar === 'hijri' || year === null || day === null || month === null || !fits
        ? true
        : day <= daysInMonth(year < 100 ? 2000 + year : year, month);
    if (!fits || !yearFits || !exists || (day === null && month === null)) {
      issues.push('date_out_of_range');
    }
  }
  if (point.week_part !== null && point.anchor !== 'week') issues.push('week_part_without_week');
  if (point.month_part !== null && point.anchor !== 'month')
    issues.push('month_part_without_month');
  if (point.weekday !== null && point.month_part !== null) issues.push('weekday_with_month_part');
  // «بعد ساعتين» needs a start: `now`, a day, or a time of the day.
  if (
    point.offset !== null &&
    point.anchor === 'none' &&
    point.time === null &&
    point.part_of_day === null
  ) {
    issues.push('offset_without_anchor');
  }
  if (point.time) {
    const { hour, minute, clock } = point.time;
    const hours = clock === '24h' ? inRange(hour, 0, 23) : inRange(hour, 0, 12);
    if (!hours || !inRange(minute, 0, 59)) issues.push('time_out_of_range');
  }
  return issues;
}

/**
 * A point that is already a span of days, so that a range needs no end: «في رمضان» (03-ai §5.4.2), «في العشر الأواخر»,
 * a whole week or month, a month named by date.
 */
const isSpan = (point: WhenPoint) =>
  (point.anchor === 'week' && point.week_part === null) ||
  (point.anchor === 'month' && point.month_part === null) ||
  point.hijri_event === 'ramadan' ||
  point.hijri_event === 'ramadan_last_ten' ||
  // «في مارس»: a month named without a day (R19).
  (point.anchor === 'date' && point.date?.day === null);

/**
 * The combinations that no rule can resolve (03-ai §5.4.3 trigger 1). `fromWire` (T2.4-90) refuses the same ones, so a
 * spec that comes from the model and one that comes from a fixture are checked alike. With `text`, `raw` must be in it,
 * compared after the Arabic fold, because the clean text and the model may spell a letter differently.
 */
export function whenSpecIssues(spec: WhenSpec, text?: string): WhenSpecIssue[] {
  const issues = pointIssues(spec, 'start');
  if (spec.range_end) issues.push(...pointIssues(spec.range_end, 'end'));
  if (spec.relation === 'range' && spec.range_end === null && !isSpan(spec))
    issues.push('range_without_end');
  if (spec.relation !== 'range' && spec.range_end !== null) issues.push('end_without_range');
  if (
    spec.fuzzy !== null &&
    (spec.anchor !== 'none' || spec.time !== null || spec.part_of_day !== null)
  ) {
    issues.push('fuzzy_with_date');
  }
  if (spec.recurrence) {
    const { interval, bymonthday } = spec.recurrence;
    if (interval < 1 || (bymonthday !== null && bymonthday !== -1 && !inRange(bymonthday, 1, 31))) {
      issues.push('recurrence_out_of_range');
    }
  }
  if (
    text !== undefined &&
    spec.raw.trim() !== '' &&
    !normalizeArabic(text).includes(normalizeArabic(spec.raw))
  ) {
    issues.push('raw_not_found');
  }
  return [...new Set(issues)];
}
