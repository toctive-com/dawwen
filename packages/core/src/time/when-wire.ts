// SPDX-License-Identifier: AGPL-3.0-only
// `WhenSpecWire` (03-ai §5.4.4): the flat form of `WhenSpec` v1 that model calls answer in. The nested domain type puts
// `ExtractResult` at depth 6–7 and every `nullable()` is a union, which Anthropic caps at 16 per schema (T2.3-90). So
// the wire form has no nested objects and no nulls: an absent enum is `none`, an absent text is `""`, the date and the
// time are one text each (parts not said stay blank), the offset is one amount with a unit, and the range end and the
// recurrence are prefixed scalars. `fromWire` refuses what `whenSpecIssues` refuses (§5.4.3 trigger 1).
import { z } from 'zod';
import {
  partOfDaySchema,
  type WhenPoint,
  type WhenSpec,
  type WhenSpecIssue,
  whenSpecIssues,
  whenSpecSchema,
  whenWeekdaySchema,
} from './when-spec.js';

const point = whenSpecSchema.shape;
const NONE = 'none' as const;

/** An enum of the domain type with `none` for null. */
const orNone = <V extends string>(values: readonly V[]) => z.enum([NONE, ...values]);

const weekdayWire = orNone(whenWeekdaySchema.options);
const qualifierWire = orNone(point.qualifier.unwrap().options);
const weekPartWire = orNone(point.week_part.unwrap().options);
const monthPartWire = orNone(point.month_part.unwrap().options);
const hijriEventWire = orNone(point.hijri_event.unwrap().options);
const partOfDayWire = orNone(partOfDaySchema.options);
const clockWire = orNone(point.time.unwrap().shape.clock.options);
const OFFSET_UNITS = ['minutes', 'hours', 'days', 'weeks', 'months'] as const;
const ANCHORS = point.anchor.options;
/** The range end has no anchor of its own when there is no range end. */
const ABSENT = 'absent' as const;

/**
 * `D/M/Y` with blank parts («15/3/», «/3/», «15//2027»), Hijri with a leading `h` («h10/9/»); `""` is no date.
 * `H:MM` for the time; `""` is no time.
 */
const DATE_TEXT = /^(h?)(\d{0,2})\/(\d{0,2})\/(\d{0,4})$/;
const TIME_TEXT = /^(\d{1,2}):(\d{2})$/;

const dateText = z
  .string()
  .describe(
    '"" when no date was said; else D/M/Y with the parts not said left blank, h before a Hijri date',
  );
const timeText = z.string().describe('"" when no clock time was said; else H:MM as said');

export const whenSpecWireSchema = z.object({
  v: z.literal(1),
  raw: z.string(),
  role: point.role,
  relation: point.relation,
  anchor: point.anchor,
  weekday: weekdayWire,
  qualifier: qualifierWire,
  week_part: weekPartWire,
  month_part: monthPartWire,
  date: dateText,
  hijri_event: hijriEventWire,
  /** Signed: «قبل رمضان بأسبوع» is -1 weeks. 0 with unit `none` when there is no offset. */
  offset: z.number().int(),
  offset_unit: orNone(OFFSET_UNITS),
  part_of_day: partOfDayWire,
  time: timeText,
  time_clock: clockWire,
  fuzzy: orNone(point.fuzzy.unwrap().options),
  ambiguity_hint: point.ambiguity_hint,
  /** The end of a range (relation `range` only); `end_anchor: absent` when there is none. */
  end_raw: z.string(),
  end_anchor: z.enum([ABSENT, ...ANCHORS]),
  end_weekday: weekdayWire,
  end_qualifier: qualifierWire,
  end_week_part: weekPartWire,
  end_month_part: monthPartWire,
  end_date: dateText,
  end_hijri_event: hijriEventWire,
  end_part_of_day: partOfDayWire,
  end_time: timeText,
  end_time_clock: clockWire,
  /** `rec_freq: none` when nothing repeats; then the other `rec_*` are 0, [] and `none`. */
  rec_freq: orNone(point.recurrence.unwrap().shape.freq.options),
  rec_interval: z.number().int(),
  rec_byday: z.array(whenWeekdaySchema),
  /** 0 is none; -1 is the last day of the month. */
  rec_bymonthday: z.number().int(),
  rec_month_part: monthPartWire,
});
export type WhenSpecWire = z.infer<typeof whenSpecWireSchema>;

/** A `WhenSpec` that the wire form cannot carry: `toWire` throws it, so a test or a few-shot never loses a field. */
export class WhenWireError extends Error {
  override readonly name = 'WhenWireError';
}

const none = <T extends string>(value: T | null): T | typeof NONE => value ?? NONE;
const nullable = <T extends string>(value: T): Exclude<T, typeof NONE> | null =>
  value === NONE ? null : (value as Exclude<T, typeof NONE>);

const blank = (value: number | null) => (value === null ? '' : String(value));

function dateToText(date: WhenPoint['date']): string {
  if (!date) return '';
  const prefix = date.calendar === 'hijri' ? 'h' : '';
  return `${prefix}${blank(date.day)}/${blank(date.month)}/${blank(date.year)}`;
}

function textToDate(text: string): WhenPoint['date'] | 'malformed' {
  if (text === '') return null;
  const match = DATE_TEXT.exec(text);
  if (!match) return 'malformed';
  const [, hijri, day = '', month = '', year = ''] = match;
  const number = (part: string) => (part === '' ? null : Number(part));
  return {
    day: number(day),
    month: number(month),
    year: number(year),
    calendar: hijri ? 'hijri' : 'gregorian',
  };
}

const timeToText = (time: WhenPoint['time']) =>
  time ? `${time.hour}:${String(time.minute).padStart(2, '0')}` : '';

function textToTime(
  text: string,
  clock: z.infer<typeof clockWire>,
): WhenPoint['time'] | 'malformed' {
  if (text === '' && clock === NONE) return null;
  const match = TIME_TEXT.exec(text);
  if (!match || clock === NONE) return 'malformed';
  return { hour: Number(match[1]), minute: Number(match[2]), clock };
}

/**
 * The one amount and unit of an offset. Minutes and hours add up in minutes and days and weeks in days, since each
 * pair counts alike (elapsed time; calendar days); other mixes («بعد شهر ويومين») have no wire form.
 */
function offsetToWire(offset: WhenPoint['offset']): Pick<WhenSpecWire, 'offset' | 'offset_unit'> {
  if (!offset) return { offset: 0, offset_unit: NONE };
  const used = OFFSET_UNITS.filter((unit) => offset[unit] !== 0);
  if (used.length === 0) return { offset: 0, offset_unit: 'minutes' };
  const [unit] = used as [(typeof OFFSET_UNITS)[number]];
  if (used.length === 1) return { offset: offset[unit], offset_unit: unit };
  const only = (units: readonly string[]) => used.every((u) => units.includes(u));
  if (only(['minutes', 'hours']))
    return { offset: offset.hours * 60 + offset.minutes, offset_unit: 'minutes' };
  if (only(['days', 'weeks']))
    return { offset: offset.weeks * 7 + offset.days, offset_unit: 'days' };
  throw new WhenWireError(`An offset in ${used.join(' and ')} has no wire form`);
}

function wireToOffset({
  offset,
  offset_unit,
}: Pick<WhenSpecWire, 'offset' | 'offset_unit'>): WhenPoint['offset'] | 'malformed' {
  if (offset_unit === NONE) return offset === 0 ? null : 'malformed';
  return { minutes: 0, hours: 0, days: 0, weeks: 0, months: 0, [offset_unit]: offset };
}

const NO_END = {
  end_raw: '',
  end_anchor: ABSENT,
  end_weekday: NONE,
  end_qualifier: NONE,
  end_week_part: NONE,
  end_month_part: NONE,
  end_date: '',
  end_hijri_event: NONE,
  end_part_of_day: NONE,
  end_time: '',
  end_time_clock: NONE,
} as const satisfies Partial<WhenSpecWire>;

const NO_RECURRENCE = {
  rec_freq: NONE,
  rec_interval: 0,
  rec_byday: [],
  rec_bymonthday: 0,
  rec_month_part: NONE,
} as const satisfies Partial<WhenSpecWire>;

/** The wire form of a spec, for few-shots (F2.8) and tests. Throws `WhenWireError` when a field would be lost. */
export function toWire(spec: WhenSpec): WhenSpecWire {
  const end = spec.range_end;
  if (end?.offset) throw new WhenWireError('A range end with an offset has no wire form');
  if (spec.recurrence?.bymonthday === 0) throw new WhenWireError('bymonthday 0 is not a day');
  return {
    v: spec.v,
    raw: spec.raw,
    role: spec.role,
    relation: spec.relation,
    anchor: spec.anchor,
    weekday: none(spec.weekday),
    qualifier: none(spec.qualifier),
    week_part: none(spec.week_part),
    month_part: none(spec.month_part),
    date: dateToText(spec.date),
    hijri_event: none(spec.hijri_event),
    ...offsetToWire(spec.offset),
    part_of_day: none(spec.part_of_day),
    time: timeToText(spec.time),
    time_clock: none(spec.time?.clock ?? null),
    fuzzy: none(spec.fuzzy),
    ambiguity_hint: spec.ambiguity_hint,
    ...(end
      ? {
          end_raw: end.raw,
          end_anchor: end.anchor,
          end_weekday: none(end.weekday),
          end_qualifier: none(end.qualifier),
          end_week_part: none(end.week_part),
          end_month_part: none(end.month_part),
          end_date: dateToText(end.date),
          end_hijri_event: none(end.hijri_event),
          end_part_of_day: none(end.part_of_day),
          end_time: timeToText(end.time),
          end_time_clock: none(end.time?.clock ?? null),
        }
      : NO_END),
    ...(spec.recurrence
      ? {
          rec_freq: spec.recurrence.freq,
          rec_interval: spec.recurrence.interval,
          rec_byday: [...spec.recurrence.byday],
          rec_bymonthday: spec.recurrence.bymonthday ?? 0,
          rec_month_part: none(spec.recurrence.month_part),
        }
      : NO_RECURRENCE),
  };
}

export type FromWireResult =
  | { ok: true; spec: WhenSpec }
  /** `schema`: not a wire spec, or a field that contradicts its neighbour (a `none` unit with an amount). */
  | { ok: false; issues: WhenSpecIssue[] };

const malformed: FromWireResult = { ok: false, issues: ['schema'] };

/**
 * The domain spec of a model answer, refused exactly as the resolver refuses it (§5.4.3 trigger 1). With `text`, `raw`
 * must be in it.
 */
export function fromWire(input: unknown, text?: string): FromWireResult {
  const parsed = whenSpecWireSchema.safeParse(input);
  if (!parsed.success) return malformed;
  const wire = parsed.data;
  const date = textToDate(wire.date);
  const time = textToTime(wire.time, wire.time_clock);
  const offset = wireToOffset(wire);
  if (date === 'malformed' || time === 'malformed' || offset === 'malformed') return malformed;

  let range_end: WhenPoint | null = null;
  if (wire.end_anchor === ABSENT) {
    const { end_anchor: _, ...rest } = NO_END;
    const leftovers = Object.entries(rest).some(
      ([key, value]) => wire[key as keyof typeof rest] !== value,
    );
    if (leftovers) return malformed;
  } else {
    const endDate = textToDate(wire.end_date);
    const endTime = textToTime(wire.end_time, wire.end_time_clock);
    if (endDate === 'malformed' || endTime === 'malformed') return malformed;
    range_end = {
      raw: wire.end_raw,
      anchor: wire.end_anchor,
      weekday: nullable(wire.end_weekday),
      qualifier: nullable(wire.end_qualifier),
      week_part: nullable(wire.end_week_part),
      month_part: nullable(wire.end_month_part),
      date: endDate,
      hijri_event: nullable(wire.end_hijri_event),
      offset: null,
      part_of_day: nullable(wire.end_part_of_day),
      time: endTime,
    };
  }

  let recurrence: WhenSpec['recurrence'] = null;
  if (wire.rec_freq === NONE) {
    const { rec_freq: _, rec_byday, ...rest } = NO_RECURRENCE;
    const leftovers =
      wire.rec_byday.length !== rec_byday.length ||
      Object.entries(rest).some(([key, value]) => wire[key as keyof typeof rest] !== value);
    if (leftovers) return malformed;
  } else {
    recurrence = {
      freq: wire.rec_freq,
      interval: wire.rec_interval,
      byday: wire.rec_byday,
      bymonthday: wire.rec_bymonthday === 0 ? null : wire.rec_bymonthday,
      month_part: nullable(wire.rec_month_part),
    };
  }

  const spec: WhenSpec = {
    raw: wire.raw,
    anchor: wire.anchor,
    weekday: nullable(wire.weekday),
    qualifier: nullable(wire.qualifier),
    week_part: nullable(wire.week_part),
    month_part: nullable(wire.month_part),
    date,
    hijri_event: nullable(wire.hijri_event),
    offset,
    part_of_day: nullable(wire.part_of_day),
    time,
    v: wire.v,
    role: wire.role,
    relation: wire.relation,
    range_end,
    recurrence,
    fuzzy: nullable(wire.fuzzy),
    ambiguity_hint: wire.ambiguity_hint,
  };
  // The domain schema also checks what the wire form cannot (integers that are whole, the literal version).
  if (!whenSpecSchema.safeParse(spec).success) return malformed;
  const issues = whenSpecIssues(spec, text);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, spec };
}
