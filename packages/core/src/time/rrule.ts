// SPDX-License-Identifier: AGPL-3.0-only
// Recurrence (F2.4 R15, T2.4-06): «كل أسبوع», «كل اتنين وخميس», «أول كل شهر», «كل يوم بعد الفجر» to an RFC 5545 RRULE
// (what `items.rrule` stores, 02 §2.4) plus the time of day each occurrence takes: a wall-clock time, a prayer anchor
// (`AnchorSpec`, T5.6-03; what `reminders.anchor` + `offset_min` store, F4.3 Behavior 3) or the whole day.
//
// The rule is evaluated on the civil days of the user's zone and only then turned into instants, so an occurrence
// keeps its wall-clock time across Egypt's clock changes (a skipped 00:xx moves to the first valid minute, a repeated
// one takes the first, F2.4 Behavior 5), and a prayer-anchored one follows that day's adhan.
//
// Only the RRULE parts that Egyptian phrases produce are read: FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, BYDAY
// without ordinals, BYMONTHDAY (negative = from the month's end), BYMONTH, WKST, COUNT and UNTIL. The time lives
// outside the rule (RFC 5545 DTSTART; `items.due_at`/`start_at`), never in BYHOUR. A rule with any other part is refused
// with a `RangeError` rather than evaluated wrongly; F4.3's custom-rule editor (T4.3-04/T4.3-08) decides whether more
// of RFC 5545 is needed and whether the `rrule` package takes over, keeping these functions' answers (the tests below
// are the parity cases).
//
// Pure: `now` and the prayer times are passed in, never read.
import {
  type AnchorSpec,
  anchorToInstant,
  assertAnchorSpec,
  MAX_ANCHOR_OFFSET_MIN,
  type PrayerTimesOf,
} from './anchor.js';
import type { ResolveContext } from './context.js';
import { DEFAULT_SUHOOR_OFFSET_MIN } from './prayer.js';
import { resolveRelative, weekStartOf } from './relative.js';
import type { Resolution, ResolveResult } from './resolution.js';
import { clockReadings, spokenTimeOf } from './spoken-time.js';
import {
  type PartOfDay,
  type WhenSpec,
  type WhenWeekday,
  whenSpecIssues,
  whenSpecSchema,
} from './when-spec.js';
import {
  addDays,
  addMonths,
  compareDates,
  daysBetween,
  daysInMonth,
  fromLocal,
  isoDate,
  isZone,
  type LocalDate,
  localDateOf,
  parseIsoDate,
  weekdayOf,
  type ZonedInstant,
} from './zone.js';

// ── The rule ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';

/** The end of a rule: `UNTIL=20270131` (a day in the user's zone, inclusive) or `UNTIL=20270131T220000Z`. */
export type RecurrenceUntil = { date: LocalDate } | { instant: Date };

/** The parsed RRULE: the subset of RFC 5545 §3.3.10 named at the top of this file. */
export interface RecurrenceRule {
  freq: RecurrenceFreq;
  /** ≥ 1: «كل أسبوعين» is 2. */
  interval: number;
  /** Days of the week without ordinals; an expansion for WEEKLY, MONTHLY and YEARLY, a limit for DAILY. */
  byday: WhenWeekday[];
  /** 1–31, or −1…−31 from the end of the month (−1 is «آخر الشهر»). */
  bymonthday: number[];
  /** 1–12 */
  bymonth: number[];
  /** The first day of the week (RFC default Monday; Dawwen writes Saturday, D-036). Matters for WEEKLY with INTERVAL > 1. */
  wkst: WhenWeekday;
  count: number | null;
  until: RecurrenceUntil | null;
}

/** Sunday first, as `weekdayOf` and `time_prefs.week_start` count. */
const WEEKDAYS: readonly WhenWeekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const RFC_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const FREQS: Readonly<Record<string, RecurrenceFreq>> = {
  DAILY: 'daily',
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  YEARLY: 'yearly',
};

const dayIndex = (day: WhenWeekday) => WEEKDAYS.indexOf(day);
const weekdayName = (date: LocalDate): WhenWeekday => WEEKDAYS[weekdayOf(date)] as WhenWeekday;

function readDay(code: string): WhenWeekday {
  const index = RFC_DAYS.indexOf(code as (typeof RFC_DAYS)[number]);
  if (index < 0) {
    // «1MO», «-1FR»: the n-th weekday of a month. No Egyptian phrase of R15 says it yet.
    throw new RangeError(`Unsupported BYDAY value: ${code}`);
  }
  return WEEKDAYS[index] as WhenWeekday;
}

function readInt(key: string, text: string, min: number, max: number): number {
  if (!/^[+-]?\d+$/.test(text)) throw new RangeError(`${key} is not a number: ${text}`);
  const value = Number(text);
  if (value < min || value > max) throw new RangeError(`${key} out of range: ${text}`);
  return value;
}

function readUntil(text: string): RecurrenceUntil {
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (date) {
    const parsed = parseIsoDate(`${date[1]}-${date[2]}-${date[3]}`);
    if (parsed) return { date: parsed };
  }
  const instant = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(text);
  if (instant) {
    const [year, month, day, hour, minute, second] = instant.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const at = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    const real =
      at.getUTCMonth() === month - 1 && at.getUTCDate() === day && at.getUTCHours() === hour;
    if (real && minute < 60 && second < 60) return { instant: at };
  }
  // A floating or TZID-bound UNTIL needs DTSTART's form; Dawwen writes only these two.
  throw new RangeError(`Unsupported UNTIL: ${text}`);
}

/** Reads an RRULE (`FREQ=WEEKLY;BYDAY=SU`, with or without `RRULE:`). Throws a `RangeError` on anything else. */
export function parseRRule(text: string): RecurrenceRule {
  const body = text.trim().replace(/^RRULE:/i, '');
  const parts = new Map<string, string>();
  for (const part of body.split(';')) {
    const match = /^([A-Za-z]+)=(.+)$/.exec(part);
    if (!match) throw new RangeError(`Not an RRULE part: ${part}`);
    const key = (match[1] as string).toUpperCase();
    if (parts.has(key)) throw new RangeError(`${key} given twice`);
    parts.set(key, (match[2] as string).toUpperCase());
  }
  const freqText = parts.get('FREQ');
  const freq = freqText === undefined ? undefined : FREQS[freqText];
  if (!freq) throw new RangeError(`Unsupported FREQ: ${freqText ?? '(none)'}`);
  const list = (key: string) => parts.get(key)?.split(',') ?? [];
  const rule: RecurrenceRule = {
    freq,
    interval: parts.has('INTERVAL') ? readInt('INTERVAL', parts.get('INTERVAL')!, 1, 9999) : 1,
    byday: list('BYDAY').map(readDay),
    bymonthday: list('BYMONTHDAY').map((value) => readInt('BYMONTHDAY', value, -31, 31)),
    bymonth: list('BYMONTH').map((value) => readInt('BYMONTH', value, 1, 12)),
    wkst: parts.has('WKST') ? readDay(parts.get('WKST')!) : 'mon',
    count: parts.has('COUNT') ? readInt('COUNT', parts.get('COUNT')!, 1, 100_000) : null,
    until: parts.has('UNTIL') ? readUntil(parts.get('UNTIL')!) : null,
  };
  for (const key of parts.keys()) {
    if (!KNOWN_PARTS.has(key)) throw new RangeError(`Unsupported RRULE part: ${key}`);
  }
  if (rule.bymonthday.includes(0)) throw new RangeError('BYMONTHDAY out of range: 0');
  // RFC 5545 §3.3.10: BYMONTHDAY MUST NOT be given with WEEKLY; COUNT and UNTIL MUST NOT occur together.
  if (rule.freq === 'weekly' && rule.bymonthday.length > 0)
    throw new RangeError('BYMONTHDAY is not allowed with FREQ=WEEKLY');
  if (rule.count !== null && rule.until !== null)
    throw new RangeError('COUNT and UNTIL are not allowed together');
  return rule;
}

const KNOWN_PARTS = new Set([
  'FREQ',
  'INTERVAL',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
  'WKST',
  'COUNT',
  'UNTIL',
]);

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

function formatUntil(until: RecurrenceUntil): string {
  if ('date' in until) {
    const { year, month, day } = until.date;
    return `${pad(year, 4)}${pad(month)}${pad(day)}`;
  }
  return until.instant
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}

/**
 * The canonical text of a rule: parts in a fixed order, BYDAY in the order of the rule's week, INTERVAL only above 1
 * and WKST only where it changes the occurrences (WEEKLY with INTERVAL > 1), so «كل يوم حد» is `FREQ=WEEKLY;BYDAY=SU`
 * as F2.4 R15 writes it. `parseRRule(formatRRule(rule))` gives the same occurrences.
 */
export function formatRRule(rule: RecurrenceRule): string {
  const fromWkst = (day: WhenWeekday) => (dayIndex(day) - dayIndex(rule.wkst) + 7) % 7;
  const days = [...new Set(rule.byday)].sort((a, b) => fromWkst(a) - fromWkst(b));
  const sortedNumbers = (values: number[]) =>
    [...new Set(values)].sort((a, b) => (a > 0 && b < 0 ? -1 : a < 0 && b > 0 ? 1 : a - b));
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.bymonth.length > 0) parts.push(`BYMONTH=${sortedNumbers(rule.bymonth).join(',')}`);
  if (rule.bymonthday.length > 0)
    parts.push(`BYMONTHDAY=${sortedNumbers(rule.bymonthday).join(',')}`);
  if (days.length > 0) parts.push(`BYDAY=${days.map((day) => RFC_DAYS[dayIndex(day)]).join(',')}`);
  if (rule.freq === 'weekly' && rule.interval > 1)
    parts.push(`WKST=${RFC_DAYS[dayIndex(rule.wkst)]}`);
  if (rule.count !== null) parts.push(`COUNT=${rule.count}`);
  if (rule.until !== null) parts.push(`UNTIL=${formatUntil(rule.until)}`);
  return parts.join(';');
}

// ── The days of a rule ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The longest calendar gap searched between two occurrences. The Gregorian calendar repeats every 400 years, so a
 * day/month/weekday combination that exists at all («a Friday 29 April») comes back within it; a rule that finds nothing
 * in that span (BYMONTH=2;BYMONTHDAY=30) can never match and is refused. A very large INTERVAL can stretch a real gap
 * past it; no Egyptian phrase says one.
 */
export const MAX_RECURRENCE_GAP_YEARS = 400;
const MAX_GAP_DAYS = Math.ceil(MAX_RECURRENCE_GAP_YEARS * 365.25);

const monthDays = (rule: RecurrenceRule, year: number, month: number, fallbackDay: number) => {
  const last = daysInMonth(year, month);
  const inMonth = (weekday: (date: LocalDate) => boolean) =>
    Array.from({ length: last }, (_, index) => ({ year, month, day: index + 1 })).filter(weekday);
  const byWeekday = (date: LocalDate) =>
    rule.byday.length === 0 || rule.byday.includes(weekdayName(date));
  if (rule.bymonthday.length > 0) {
    const days = rule.bymonthday
      .map((value) => (value > 0 ? value : last + 1 + value))
      .filter((day) => day >= 1 && day <= last);
    return [...new Set(days)]
      .sort((a, b) => a - b)
      .map((day) => ({ year, month, day }))
      .filter(byWeekday);
  }
  if (rule.byday.length > 0) return inMonth(byWeekday);
  return fallbackDay <= last ? [{ year, month, day: fallbackDay }] : [];
};

/** The candidate days of period `k` (the k-th day, week, month or year of the rule from `start`), in order. */
function periodDays(rule: RecurrenceRule, start: LocalDate, k: number): LocalDate[] {
  const step = k * rule.interval;
  const inMonths = (date: LocalDate) =>
    rule.bymonth.length === 0 || rule.bymonth.includes(date.month);
  switch (rule.freq) {
    case 'daily': {
      const date = addDays(start, step);
      const keep =
        inMonths(date) &&
        (rule.byday.length === 0 || rule.byday.includes(weekdayName(date))) &&
        (rule.bymonthday.length === 0 ||
          monthDays(rule, date.year, date.month, 0).some((d) => d.day === date.day));
      return keep ? [date] : [];
    }
    case 'weekly': {
      const first = addDays(weekStartOf(start, dayIndex(rule.wkst)), step * 7);
      const days = rule.byday.length > 0 ? rule.byday : [weekdayName(start)];
      return Array.from({ length: 7 }, (_, index) => addDays(first, index)).filter(
        (date) => days.includes(weekdayName(date)) && inMonths(date),
      );
    }
    case 'monthly': {
      const { year, month } = addMonths({ year: start.year, month: start.month, day: 1 }, step);
      return inMonths({ year, month, day: 1 }) ? monthDays(rule, year, month, start.day) : [];
    }
    case 'yearly': {
      const year = start.year + step;
      // RFC 5545: in a YEARLY rule without BYMONTH, BYMONTHDAY and BYDAY expand over every month of the year.
      const expands = rule.bymonthday.length > 0 || rule.byday.length > 0;
      const months =
        rule.bymonth.length > 0
          ? [...rule.bymonth].sort((a, b) => a - b)
          : expands
            ? Array.from({ length: 12 }, (_, index) => index + 1)
            : [start.month];
      return months.flatMap((month) => monthDays(rule, year, month, start.day));
    }
  }
}

/** The first day of period `k`. */
function periodStart(rule: RecurrenceRule, start: LocalDate, k: number): LocalDate {
  const step = k * rule.interval;
  switch (rule.freq) {
    case 'daily':
      return addDays(start, step);
    case 'weekly':
      return addDays(weekStartOf(start, dayIndex(rule.wkst)), step * 7);
    case 'monthly':
      return addMonths({ year: start.year, month: start.month, day: 1 }, step);
    case 'yearly':
      return { year: start.year + step, month: 1, day: 1 };
  }
}

/** Whole periods from `start` to `date` (may be negative). */
function periodsBetween(rule: RecurrenceRule, start: LocalDate, date: LocalDate): number {
  switch (rule.freq) {
    case 'daily':
      return daysBetween(start, date);
    case 'weekly': {
      const wkst = dayIndex(rule.wkst);
      return Math.floor(daysBetween(weekStartOf(start, wkst), weekStartOf(date, wkst)) / 7);
    }
    case 'monthly':
      return (date.year - start.year) * 12 + (date.month - start.month);
    case 'yearly':
      return date.year - start.year;
  }
}

/**
 * The days of `rule` from `start` (DTSTART's day, inclusive) on, in order, with COUNT applied. `notBefore` lets an
 * evaluation skip the periods before it when there is no COUNT, which needs every occurrence from the start.
 * Unlike RFC 5545, a `start` that does not match the rule is not itself an occurrence: Dawwen always starts a series on
 * its first occurrence. Throws a `RangeError` when no next day comes within `MAX_RECURRENCE_GAP_YEARS`, so a caller
 * never takes an impossible rule for one that ended.
 */
export function* recurrenceDays(
  rule: RecurrenceRule,
  start: LocalDate,
  notBefore?: LocalDate,
): Generator<LocalDate> {
  let k = 0;
  if (rule.count === null && notBefore && compareDates(notBefore, start) > 0) {
    k = Math.max(0, Math.floor(periodsBetween(rule, start, notBefore) / rule.interval) - 1);
  }
  let emitted = 0;
  let lastHit = periodStart(rule, start, k);
  for (; ; k += 1) {
    const days = periodDays(rule, start, k).filter((date) => compareDates(date, start) >= 0);
    if (days.length === 0) {
      if (daysBetween(lastHit, periodStart(rule, start, k)) > MAX_GAP_DAYS) {
        throw new RangeError(
          `No occurrence of ${formatRRule(rule)} within ${MAX_RECURRENCE_GAP_YEARS} years of ${isoDate(lastHit)}`,
        );
      }
      continue;
    }
    lastHit = days[days.length - 1] as LocalDate;
    for (const date of days) {
      if (rule.count !== null && emitted >= rule.count) return;
      emitted += 1;
      yield date;
    }
  }
}

// ── A series and its occurrences ────────────────────────────────────────────────────────────────────────────────────

/** The time of day of every occurrence. */
export type RecurrenceTime =
  /** All-day / day precision: `items.due_date`, `original_date`. */
  | { kind: 'day' }
  /** A wall-clock time in the user's zone. */
  | { kind: 'clock'; hour: number; minute: number }
  /** «كل يوم بعد الفجر»: that day's adhan, moved by the anchor's offset (`reminders.rule = 'prayer_anchor'`). */
  | { kind: 'prayer'; anchor: AnchorSpec };

export interface RecurrenceSeries {
  /** The canonical RRULE, `items.rrule`. */
  rrule: string;
  /** DTSTART's day in the user's zone: the first occurrence. */
  start: LocalDate;
  time: RecurrenceTime;
}

export interface Occurrence {
  /** The day of the rule; for a prayer anchor, the day of the prayer («قبل الفجر» of a day falls the night before). */
  date: LocalDate;
  /** Null for a day series. */
  at: Date | null;
  /** A clock time that the zone skipped or repeated on that day (F2.4 Behavior 5). */
  dst_shift: Exclude<ZonedInstant['shift'], 'exact'> | null;
}

export interface OccurrenceOptions {
  /** Needed for a prayer series: `prayerTimesAt(location)` or `ResolveContext.prayer_times`. */
  prayer_times?: PrayerTimesOf;
}

function occurrenceOn(
  date: LocalDate,
  time: RecurrenceTime,
  zone: string,
  options: OccurrenceOptions,
): Occurrence {
  switch (time.kind) {
    case 'day':
      return { date, at: null, dst_shift: null };
    case 'clock': {
      const zoned = fromLocal({ ...date, hour: time.hour, minute: time.minute }, zone);
      return { date, at: zoned.instant, dst_shift: zoned.shift === 'exact' ? null : zoned.shift };
    }
    case 'prayer': {
      if (!options.prayer_times) throw new RangeError('A prayer series needs prayer_times');
      return {
        date,
        at: anchorToInstant(date, time.anchor, options.prayer_times),
        dst_shift: null,
      };
    }
  }
}

const afterUntil = (occurrence: Occurrence, until: RecurrenceUntil, zone: string) => {
  if ('date' in until) return compareDates(occurrence.date, until.date) > 0;
  if (occurrence.at === null)
    return compareDates(occurrence.date, localDateOf(until.instant, zone)) > 0;
  return occurrence.at.getTime() > until.instant.getTime();
};

/**
 * The next `n` occurrences of `series` at or after `from`, evaluated in `zone`: those whose instant is not before
 * `from`, or for a day series those on or after `from`'s day in `zone`. Fewer when the rule ends (COUNT, UNTIL).
 */
export function nextOccurrences(
  series: RecurrenceSeries,
  from: Date,
  zone: string,
  n: number,
  options: OccurrenceOptions = {},
): Occurrence[] {
  if (Number.isNaN(from.getTime())) throw new RangeError('Invalid from');
  if (!isZone(zone)) throw new RangeError(`Unknown time zone: ${zone}`);
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Invalid count: ${n}`);
  if (series.time.kind === 'prayer') assertAnchorSpec(series.time.anchor);
  const rule = parseRRule(series.rrule);
  const fromDay = localDateOf(from, zone);
  const found: Occurrence[] = [];
  if (n === 0) return found;
  // An anchor of up to 12 hours can put a day's occurrence on the evening before it: start a day early.
  for (const date of recurrenceDays(rule, series.start, addDays(fromDay, -1))) {
    const occurrence = occurrenceOn(date, series.time, zone, options);
    if (rule.until && afterUntil(occurrence, rule.until, zone)) break;
    const due =
      occurrence.at === null
        ? compareDates(date, fromDay) >= 0
        : occurrence.at.getTime() >= from.getTime();
    if (due) {
      found.push(occurrence);
      if (found.length >= n) break;
    }
  }
  return found;
}

// ── From a WhenSpec ─────────────────────────────────────────────────────────────────────────────────────────────────

// The marks of the F2.4 R02/R17 rows, the same as `parts-of-day.ts` (T2.4-03, PR #190) gives a one-off phrase; once
// that file is on main these are read from its `PART_RULES` and constants instead (T2.4-06 status note).
/** R02 «بعد الضهر» = Dhuhr + 30, «قبل X» = X − 30; the F2.4 edge case «بعد صلاة الجمعة» = Dhuhr + 45; R17. */
const AFTER_PRAYER_MIN = 30;
const BEFORE_PRAYER_MIN = 30;
const AFTER_JUMUAH_MIN = 45;
const BEFORE_IFTAR_MIN = 60;
const AFTER_IFTAR_MIN = 45;
const AFTER_TARAWEEH_MIN = 90;

const at = (prayer: AnchorSpec['prayer'], minutes = 0): RecurrenceTime => ({
  kind: 'prayer',
  anchor: {
    prayer,
    relation: minutes < 0 ? 'before' : 'after',
    offset_min: Math.abs(minutes),
  },
});
const clockAt = (hour: number, minute = 0): RecurrenceTime => ({ kind: 'clock', hour, minute });

/** A time of day as minutes from the start of the rule's day (1440 is the next midnight), or an adhan ± minutes. */
type Mark = { minutes: number } | { prayer: AnchorSpec['prayer']; plus: number };
const mark = (minutes: number): Mark => ({ minutes });
const adhan = (prayer: AnchorSpec['prayer'], plus = 0): Mark => ({ prayer, plus });

/**
 * The time of each occurrence for a part of the day, by the F2.4 R02/R17 rows. «نص الليل» is 00:00 of the next date
 * (R02), so «كل خميس نص الليل» is the night after each Thursday. «آخر النهار» (R05) depends on the day's work hours and
 * is not a fixed time, so it is not here.
 */
const PART_MARKS: Readonly<Record<Exclude<PartOfDay, 'work_end'>, Mark>> = {
  early_morning: adhan('fajr'),
  morning: mark(9 * 60),
  noon: adhan('dhuhr'),
  afternoon: adhan('dhuhr', AFTER_PRAYER_MIN),
  evening: adhan('maghrib'),
  night: mark(21 * 60),
  late_night: mark(23 * 60 + 30),
  midnight: mark(24 * 60),
  fajr: adhan('fajr'),
  dhuhr: adhan('dhuhr'),
  asr: adhan('asr'),
  maghrib: adhan('maghrib'),
  isha: adhan('isha'),
  before_fajr: adhan('fajr', -BEFORE_PRAYER_MIN),
  before_dhuhr: adhan('dhuhr', -BEFORE_PRAYER_MIN),
  before_asr: adhan('asr', -BEFORE_PRAYER_MIN),
  before_maghrib: adhan('maghrib', -BEFORE_PRAYER_MIN),
  before_isha: adhan('isha', -BEFORE_PRAYER_MIN),
  after_fajr: adhan('fajr', AFTER_PRAYER_MIN),
  after_dhuhr: adhan('dhuhr', AFTER_PRAYER_MIN),
  after_asr: adhan('asr', AFTER_PRAYER_MIN),
  after_maghrib: adhan('maghrib', AFTER_PRAYER_MIN),
  after_isha: adhan('isha', AFTER_PRAYER_MIN),
  jumuah: adhan('dhuhr'),
  after_jumuah: adhan('dhuhr', AFTER_JUMUAH_MIN),
  // `religious_prefs.ramadan_profile.suhoor_offset_min` is not in the resolver context yet: the default meanwhile.
  suhoor: adhan('fajr', -DEFAULT_SUHOOR_OFFSET_MIN),
  before_iftar: adhan('maghrib', -BEFORE_IFTAR_MIN),
  iftar: adhan('maghrib'),
  after_iftar: adhan('maghrib', AFTER_IFTAR_MIN),
  taraweeh: adhan('isha'),
  after_taraweeh: adhan('isha', AFTER_TARAWEEH_MIN),
};

/** Said as a deadline, «قبل <صلاة>» ends at the adhan itself («لازم أخلص قبل المغرب»), as in T2.4-03. */
const DUE_MARKS: Partial<Record<PartOfDay, Mark>> = {
  before_fajr: adhan('fajr'),
  before_dhuhr: adhan('dhuhr'),
  before_asr: adhan('asr'),
  before_maghrib: adhan('maghrib'),
  before_isha: adhan('isha'),
};

/**
 * R17: the Ramadan parts, with the fasting day each belongs to in days from its own date (taraweeh is prayed on the
 * night before its fasting day).
 */
const RAMADAN_PARTS: Partial<Record<PartOfDay, number>> = {
  suhoor: 0,
  before_iftar: 0,
  iftar: 0,
  after_iftar: 0,
  taraweeh: 1,
  after_taraweeh: 1,
};
/** R17: a Ramadan phrase whose first occurrence is outside Ramadan still resolves, with this confidence. */
const OUTSIDE_RAMADAN_CONFIDENCE = 0.6;

const MONTH_PART_DAY = { start: 1, mid: 15, end: -1 } as const;
/** R03: a bare hour with two plausible readings. */
const BARE_HOUR_CONFIDENCE = 0.6;

type Refusal = Extract<ResolveResult, { ok: false }>;

export type RecurrenceResult =
  | {
      ok: true;
      /** `value` is `{kind: 'recurrence', rrule}`; precision `exact` with a time, else `day`. */
      resolution: Resolution;
      series: RecurrenceSeries;
      /** The first occurrence: the item's `due_at`/`start_at` (or `due_date`). */
      first: Occurrence;
      /** With an ambiguity: the series of each option, by its `key`. */
      series_options: { key: string; series: RecurrenceSeries; first: Occurrence }[];
    }
  | Refusal;

const notImplemented = (feature: string): RecurrenceResult => ({
  ok: false,
  reason: 'not_implemented',
  feature: `recurrence:${feature}`,
});

/**
 * A reading of the time of each occurrence. `day_shift` is how many days after the day the phrase names it falls:
 * «نص الليل» (00:00 of the next date) and a clock time moved over midnight by an offset.
 */
interface TimeReading {
  key: string;
  time: RecurrenceTime;
  day_shift: number;
}

const clockReading = (key: string, minutes: number): TimeReading => {
  const day_shift = Math.floor(minutes / 1440);
  const minute = minutes - day_shift * 1440;
  return { key, time: clockAt(Math.floor(minute / 60), minute % 60), day_shift };
};

/** The time readings of the spec: a spoken time (two for a bare 7–11, R03), else its part of the day, else the day. */
function timesOf(spec: WhenSpec): TimeReading[] | string {
  const { minutes = 0, hours = 0, days = 0, weeks = 0, months = 0 } = spec.offset ?? {};
  if (days !== 0 || weeks !== 0 || months !== 0) return 'day_offset';
  const shift = hours * 60 + minutes;
  const spoken = spokenTimeOf(spec);
  if (spoken) {
    return clockReadings(spoken).map(({ half, minute_of_day }) =>
      clockReading(half, minute_of_day + shift),
    );
  }
  if (spec.part_of_day === 'work_end') return 'work_end';
  if (spec.part_of_day !== null) {
    const part =
      (spec.role === 'due' ? DUE_MARKS[spec.part_of_day] : undefined) ??
      PART_MARKS[spec.part_of_day];
    if ('minutes' in part) return [clockReading('only', part.minutes + shift)];
    const signed = part.plus + shift;
    if (Math.abs(signed) > MAX_ANCHOR_OFFSET_MIN) return 'anchor_offset';
    return [{ key: 'only', time: at(part.prayer, signed), day_shift: 0 }];
  }
  if (shift !== 0) return 'hours_on_day';
  return [{ key: 'only', time: { kind: 'day' }, day_shift: 0 }];
}

/**
 * `rule` moved `days` (±1) later, so that a time past midnight is stored on the day it happens: «كل خميس نص الليل» is
 * `BYDAY=FR` at 00:00. A string when the moved days cannot be written as a rule (the day after the 31st exists only
 * after a 31-day month).
 */
function shiftRule(rule: RecurrenceRule, days: number): RecurrenceRule | string {
  if (days === 0) return rule;
  if (Math.abs(days) !== 1) return 'time_shift';
  const byday = rule.byday.map((day) => WEEKDAYS[(dayIndex(day) + days + 7) % 7] as WhenWeekday);
  // «Every Friday of the month» at midnight would spill into the next month after its last Friday.
  const spills =
    (rule.freq === 'monthly' || rule.freq === 'yearly') &&
    byday.length > 0 &&
    rule.bymonthday.length === 0;
  if (spills || rule.bymonthday.length > 1) return 'time_shift';
  if (rule.bymonthday.length === 0) return { ...rule, byday };
  const [day] = rule.bymonthday as [number];
  // A day that stays inside every month moves by one; the first or the last moves into the next or previous month.
  let bymonthday: number;
  let monthShift = 0;
  if (days === 1) {
    if ((day >= 1 && day <= 27) || day <= -2) bymonthday = day + 1;
    else if (day === -1) [bymonthday, monthShift] = [1, 1];
    else return 'time_shift';
  } else if ((day >= 2 && day <= 28) || (day >= -27 && day <= -1)) bymonthday = day - 1;
  else if (day === 1) [bymonthday, monthShift] = [-1, -1];
  else return 'time_shift';
  if (monthShift !== 0 && rule.freq === 'daily' && rule.bymonth.length > 0) return 'time_shift';
  const bymonth = rule.bymonth.map((month) => ((month - 1 + monthShift + 12) % 12) + 1);
  return { ...rule, byday, bymonthday: [bymonthday], bymonth };
}

/** «Is Ramadan mode active on date D?» (02 §7.3), asked of `core/calendar`, never of `seasons`. */
function isRamadanDay(date: LocalDate, ctx: ResolveContext): boolean {
  return ctx.calendar
    .days(date, date)
    .some(
      (row) =>
        row.kind === 'ramadan' &&
        compareDates(row.start, date) <= 0 &&
        compareDates(date, row.end) <= 0,
    );
}

/** The day the series may start: today, or the day a day word names («من بكرة كل يوم»). */
function earliestDay(spec: WhenSpec, ctx: ResolveContext): LocalDate | Refusal {
  const today = localDateOf(ctx.now, ctx.zone);
  switch (spec.anchor) {
    case 'none':
    case 'weekday':
    case 'week':
    case 'month':
      return today;
    case 'today':
    case 'tomorrow':
    case 'day_after_tomorrow': {
      // R01 decides the day, with the user-day rollover (D-037).
      const day = resolveRelative(
        { ...spec, recurrence: null, part_of_day: null, time: null, offset: null },
        ctx,
      );
      if (!day.ok) return day;
      const { value } = day.resolution;
      if (value.kind === 'date') return parseIsoDate(value.date) ?? today;
      if (value.kind === 'instant') return localDateOf(new Date(value.at), ctx.zone);
      return { ok: false, reason: 'not_implemented', feature: `recurrence:start:${value.kind}` };
    }
    case 'date':
      // «كل سنة 15/3» names the yearly day, not a start. A dated start waits for R19.
      if (spec.recurrence?.freq === 'yearly') return today;
      return { ok: false, reason: 'not_implemented', feature: 'recurrence:anchor:date' };
    case 'now':
    case 'yesterday':
    case 'hijri_event':
      return { ok: false, reason: 'not_implemented', feature: `recurrence:anchor:${spec.anchor}` };
  }
}

/**
 * The rule a spec's `recurrence` says, made explicit from the first day where the phrase left it to DTSTART («كل أسبوع»
 * said on a Monday is `BYDAY=MO`), so that the stored rule reads the same whatever its start.
 */
function ruleOf(spec: WhenSpec, ctx: ResolveContext, earliest: LocalDate): RecurrenceRule | string {
  const recurrence = spec.recurrence!;
  const byday = new Set(recurrence.byday);
  if (spec.anchor === 'weekday' && spec.weekday !== null) byday.add(spec.weekday);
  const jumuah = spec.part_of_day === 'jumuah' || spec.part_of_day === 'after_jumuah';
  if (jumuah) {
    if ([...byday].some((day) => day !== 'fri')) return 'jumuah_not_friday';
    byday.add('fri');
  }
  const monthPart =
    recurrence.month_part ?? (spec.anchor === 'month' ? spec.month_part : null) ?? null;
  const bymonthday: number[] = [];
  if (recurrence.bymonthday !== null) bymonthday.push(recurrence.bymonthday);
  else if (monthPart !== null) bymonthday.push(MONTH_PART_DAY[monthPart]);
  const bymonth: number[] = [];
  if (recurrence.freq === 'yearly' && spec.anchor === 'date' && spec.date) {
    const { day, month, calendar } = spec.date;
    if (calendar === 'hijri') return 'hijri_yearly';
    if (month !== null) bymonth.push(month);
    if (day !== null && bymonthday.length === 0) bymonthday.push(day);
  }
  const rule: RecurrenceRule = {
    freq: recurrence.freq,
    interval: recurrence.interval,
    byday: [...byday],
    bymonthday,
    bymonth,
    wkst: WEEKDAYS[ctx.time_prefs.week_start] as WhenWeekday,
    count: null,
    until: null,
  };
  if (rule.freq === 'weekly' && rule.bymonthday.length > 0) return 'weekly_by_month_day';
  // Left to DTSTART: write it out.
  if (rule.freq === 'weekly' && rule.byday.length === 0) rule.byday = [weekdayName(earliest)];
  if (rule.freq === 'monthly' && rule.byday.length === 0 && rule.bymonthday.length === 0)
    rule.bymonthday = [earliest.day];
  if (rule.freq === 'yearly' && rule.byday.length === 0) {
    if (rule.bymonth.length === 0) rule.bymonth = [earliest.month];
    if (rule.bymonthday.length === 0) rule.bymonthday = [earliest.day];
  }
  return rule;
}

/**
 * F2.4 R15: a `WhenSpec` with a `recurrence` to its RRULE, the time of each occurrence and the first one at or after
 * `ctx.now`, in `ctx.zone`. A prayer part gives a prayer anchor, not a clock time. Pure, like
 * `resolveEgyptianExpression`, which calls this for a spec with a recurrence (wiring: see the T2.4-06 status note).
 */
export function resolveRecurrence(
  input: unknown,
  ctx: ResolveContext,
  options: { text?: string } = {},
): RecurrenceResult {
  const parsed = whenSpecSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid', issues: ['schema'] };
  const spec = parsed.data;
  const issues = whenSpecIssues(spec, options.text);
  if (issues.length > 0) return { ok: false, reason: 'invalid', issues };
  if (spec.recurrence === null) return notImplemented('none');
  if (spec.relation !== 'on') return notImplemented(`relation:${spec.relation}`);
  if (spec.fuzzy !== null) return notImplemented('fuzzy');

  const earliest = earliestDay(spec, ctx);
  if ('ok' in earliest) return earliest;
  const rule = ruleOf(spec, ctx, earliest);
  if (typeof rule === 'string') return notImplemented(rule);
  const times = timesOf(spec);
  if (typeof times === 'string') return notImplemented(times);

  const evaluation = { prayer_times: ctx.prayer_times };
  const readings: { key: string; first: Occurrence; series: RecurrenceSeries }[] = [];
  for (const { key, time, day_shift } of times) {
    const shifted = shiftRule(rule, day_shift);
    if (typeof shifted === 'string') return notImplemented(shifted);
    const rrule = formatRRule(shifted);
    // The periods of an INTERVAL > 1 count from DTSTART, so the series starts on the first day the phrase can mean
    // («كل أسبوعين يوم سبت» said on a Thursday starts this Saturday), found with the rule's INTERVAL set to 1.
    const everyPeriod = formatRRule({ ...shifted, interval: 1 });
    let found: { first: Occurrence; series: RecurrenceSeries } | null = null;
    try {
      const [next] = nextOccurrences(
        { rrule: everyPeriod, start: addDays(earliest, day_shift), time },
        ctx.now,
        ctx.zone,
        1,
        evaluation,
      );
      if (next) {
        const series: RecurrenceSeries = { rrule, start: next.date, time };
        const [first] = nextOccurrences(series, ctx.now, ctx.zone, 1, evaluation);
        if (first) found = { first, series };
      }
    } catch (error) {
      // A day no calendar has («كل سنة 30/2»): the spec cannot be resolved, so `extract.datetime` re-reads it.
      if (error instanceof RangeError) {
        return { ok: false, reason: 'invalid', issues: ['recurrence_out_of_range'] };
      }
      throw error;
    }
    if (found) readings.push({ key, ...found });
  }
  readings.sort((a, b) => (a.first.at?.getTime() ?? 0) - (b.first.at?.getTime() ?? 0));
  const [chosen, later] = readings;
  if (!chosen) return notImplemented('no_occurrence');

  const resolution: Resolution = {
    value: { kind: 'recurrence', rrule: chosen.series.rrule },
    precision: chosen.first.at === null ? 'day' : 'exact',
    rule: 'R15',
    confidence: 1,
    ambiguity: null,
    rollover_applied: false,
    dst_shift: chosen.first.dst_shift,
  };
  // R17: a Ramadan phrase whose first fasting day is outside Ramadan.
  const fastDay = spec.part_of_day === null ? undefined : RAMADAN_PARTS[spec.part_of_day];
  if (fastDay !== undefined && !isRamadanDay(addDays(chosen.first.date, fastDay), ctx)) {
    resolution.confidence = OUTSIDE_RAMADAN_CONFIDENCE;
  }
  // R03 inside a recurrence: a bare «الساعة 8» keeps both readings, and unlike a one-off time it always asks. R03's
  // «the nearer one» depends on when the phrase was said, which says nothing about every later occurrence. The
  // nearer first occurrence is the default.
  const asks = later !== undefined;
  if (asks) {
    resolution.confidence = Math.min(resolution.confidence, BARE_HOUR_CONFIDENCE);
    resolution.ambiguity = {
      options: readings.map(({ key, first }) => ({
        key,
        value: first.at
          ? { kind: 'instant', at: first.at.toISOString() }
          : { kind: 'date', date: isoDate(first.date) },
      })),
    };
  }
  return {
    ok: true,
    resolution,
    series: chosen.series,
    first: chosen.first,
    series_options: asks ? readings : [],
  };
}
