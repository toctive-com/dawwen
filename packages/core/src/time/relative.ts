// SPDX-License-Identifier: AGPL-3.0-only
// The relative day, week and month rules of F2.4 (T2.4-02): R01 «النهارده / بكرة / بعد بكرة» with the user-day
// rollover (D-037, D-114), R05 «آخر النهار», R06/R07 weekdays, R08–R10 weeks by `week_start` and the effective
// `work_days` (D-036, D-097, D-098), R11 month parts, R12 «قبل», R13 «لحد», R14 ranges and R19 dates
// (`absolute-date.ts`); on any of those days, the parts of the day of `parts-of-day.ts` (R02, R17; T2.4-03).
// A spec is first read into a `DayPoint`, the day or days it names (two or more readings when R07 cannot tell which
// Thursday is meant), and the relation then turns that into the stored value.
// Open owner question: weeks, weekdays and months count from the calendar date of `now`, and only the R01 day words
// count from the user-day, so «الأسبوع الجاي» said Saturday 01:00 (before Fajr) is the week after the one that just
// began on the calendar, although the user may still be living the previous week. Kept until the owner decides.
import { dateSpan, type DateSpan } from './absolute-date.js';
import { calendarUnconfirmed, hijriRangeEnd } from './calendar-events.js';
import type { CalendarDay, ResolveContext } from './context.js';
import {
  isPrayerAnchoredPart,
  partOfDayOn,
  type PartOfDayInstant,
  type PrayerAnchoredPart,
} from './parts-of-day.js';
import type {
  AmbiguityOption,
  Precision,
  Resolution,
  ResolvedValue,
  ResolveResult,
  RuleId,
} from './resolution.js';
import {
  AMBIGUOUS_WITHIN_MS,
  clockReadings,
  type SpokenTime,
  spokenTimeOf,
} from './spoken-time.js';
import type { WhenPoint, WhenSpec, WhenWeekday } from './when-spec.js';
import {
  addDays,
  addMonths,
  compareDates,
  daysInMonth,
  fromLocal,
  isoDate,
  type LocalDate,
  localDateOf,
  toLocal,
  weekdayOf,
  type ZonedInstant,
} from './zone.js';

/** 0 is Sunday, as in `time_prefs`. */
export const WEEKDAY_NUMBER: Readonly<Record<WhenWeekday, number>> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

/** R07: «الخميس الجاي» said this many days or fewer before that Thursday may mean either one. */
export const NEAR_WEEKDAY_DAYS = 2;
/** R07: the confidence of the default (later) reading of a near «الخميس الجاي». */
const NEAR_WEEKDAY_CONFIDENCE = 0.5;
/** R03, as `fromClock` applies it: two readings of a bare hour. */
const BARE_HOUR_CONFIDENCE = 0.6;
/** R11 «نص الشهر». */
const MID_MONTH_DAY = 15;

/** One of the days a point may mean: a day, or the days of a week or a month. Inclusive. */
interface DayReading {
  /** The ambiguity option key (R07: `nearer` / `later`); `only` when there is one reading. */
  key: string;
  first: LocalDate;
  last: LocalDate;
  /** The day a deadline on the whole span falls on: the last workday of a week (R08), the last day of a month. */
  due: LocalDate;
}

interface DayPoint {
  /** The default reading first. */
  readings: [DayReading, ...DayReading[]];
  rule: RuleId;
  /** Of a deadline on the whole point. */
  precision: Precision;
  confidence: number;
  rollover_applied: boolean;
  /** D-114: a date-only «النهارده» before the rollover ends at the next rollover instant, not at midnight. */
  ends_at: Date | null;
}

const MINUTE = 60_000;

const day = (date: LocalDate, key = 'only'): DayReading => ({
  key,
  first: date,
  last: date,
  due: date,
});

const isOneDay = (reading: DayReading) => compareDates(reading.first, reading.last) === 0;

/** Minutes after midnight of an `HH:MM` setting. */
const minutesOf = (time: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return hour * 60 + minute;
};

const at = (date: LocalDate, minuteOfDay: number, zone: string): ZonedInstant =>
  fromLocal(
    {
      ...addDays(date, Math.floor(minuteOfDay / 1440)),
      hour: Math.floor((minuteOfDay % 1440) / 60),
      minute: minuteOfDay % 60,
    },
    zone,
  );

/** What the user-day needs to know: the zone, the rollover setting and the prayer times for Fajr. */
export type UserDayContext = Pick<ResolveContext, 'zone' | 'time_prefs' | 'prayer_times'>;

/**
 * The user-day of `instant` (D-037, D-114): with `day_rollover = fajr`, the hours after midnight and before that day's
 * Fajr still belong to the day before. `rollover` is the instant that user-day ends when it has not rolled over yet.
 */
export function userDayAt(
  instant: Date,
  ctx: UserDayContext,
): { date: LocalDate; calendar: LocalDate; rollover: Date | null } {
  const wall = toLocal(instant, ctx.zone);
  const calendar: LocalDate = { year: wall.year, month: wall.month, day: wall.day };
  // Fajr is never after noon, so the prayer times are not needed for the rest of the day.
  if (ctx.time_prefs.day_rollover === 'fajr' && wall.hour < 12) {
    const { fajr } = ctx.prayer_times(calendar);
    if (instant.getTime() < fajr.getTime()) {
      return { date: addDays(calendar, -1), calendar, rollover: fajr };
    }
  }
  return { date: calendar, calendar, rollover: null };
}

/** The user-day running at `ctx.now`. */
export function userDay(ctx: UserDayContext & Pick<ResolveContext, 'now'>): {
  date: LocalDate;
  calendar: LocalDate;
  rollover: Date | null;
} {
  return userDayAt(ctx.now, ctx);
}

/** The first day of the week holding `date`, by `week_start` (D-036). */
export function weekStartOf(date: LocalDate, weekStart: number): LocalDate {
  return addDays(date, -((weekdayOf(date) - weekStart + 7) % 7));
}

const QUALIFIER_SHIFT = { plain: 0, this: 0, next: 1, after_next: 2, last: -1 } as const;
const shiftOf = (point: WhenPoint) => QUALIFIER_SHIFT[point.qualifier ?? 'plain'];

/** The minute the work hours of `date` end (R05): the span of its weekday, else the first span, else 21:00. */
function workEnd(date: LocalDate, ctx: ResolveContext): number {
  const spans = ctx.work_week.work_hours;
  const span = spans.find(({ days }) => days.includes(weekdayOf(date))) ?? spans[0];
  if (!span) return minutesOf('21:00');
  const start = minutesOf(span.start);
  const end = minutesOf(span.end);
  // An end before the start is on the next day (02 §2.14.2).
  return end <= start ? end + 1440 : end;
}

/** The workdays of the week starting `start`, in order (D-097). */
const workdaysOf = (start: LocalDate, ctx: ResolveContext) =>
  Array.from({ length: 7 }, (_, index) => addDays(start, index)).filter((date) =>
    ctx.work_week.work_days.includes(weekdayOf(date)),
  );

function weekReading(start: LocalDate, ctx: ResolveContext): DayReading {
  const last = addDays(start, 6);
  // `week_end_convention = last_workday`: a deadline on a week is its last workday (Friday by default, D-098).
  return { key: 'only', first: start, last, due: workdaysOf(start, ctx).at(-1) ?? last };
}

/** R08–R10 «الأسبوع ده / الجاي», «آخر الأسبوع», «أول الأسبوع الجاي». */
function weekPoint(point: WhenPoint, ctx: ResolveContext, today: LocalDate): DayPoint {
  const shift = shiftOf(point);
  const start = addDays(weekStartOf(today, ctx.time_prefs.week_start), shift * 7);
  const base = { rule: 'R08' as RuleId, precision: 'week' as Precision, confidence: 1 };
  const common = { rollover_applied: false, ends_at: null };
  if (point.week_part === null) return { ...base, ...common, readings: [weekReading(start, ctx)] };
  const pick = (weekStart: LocalDate) => {
    const days = workdaysOf(weekStart, ctx);
    // The settings refuse a week without workdays; the calendar week is the fallback all the same.
    const chosen = point.week_part === 'end' ? days.at(-1) : days[0];
    return chosen ?? (point.week_part === 'end' ? addDays(weekStart, 6) : weekStart);
  };
  let chosen = pick(start);
  if (shift === 0) {
    // R09: said on the last workday after its work hours, or after it, it is next week's. R10 likewise.
    const over =
      point.week_part === 'end'
        ? ctx.now.getTime() >= at(chosen, workEnd(chosen, ctx), ctx.zone).instant.getTime()
        : compareDates(chosen, today) < 0;
    if (over) chosen = pick(addDays(start, 7));
  }
  return {
    ...base,
    ...common,
    rule: point.week_part === 'end' ? 'R09' : 'R10',
    readings: [day(chosen)],
  };
}

/** R11 «آخر الشهر / أول الشهر الجاي / نص الشهر», Gregorian; a whole month without a part. */
function monthPoint(point: WhenPoint, today: LocalDate): DayPoint {
  const shift = shiftOf(point);
  const monthOf = (months: number) => addMonths({ ...today, day: 1 }, months);
  const partOf = (first: LocalDate): LocalDate => {
    const last = daysInMonth(first.year, first.month);
    if (point.month_part === 'start') return first;
    if (point.month_part === 'mid') return { ...first, day: MID_MONTH_DAY };
    return { ...first, day: last };
  };
  const common = { rule: 'R11' as RuleId, confidence: 1, rollover_applied: false, ends_at: null };
  const first = monthOf(shift);
  if (point.month_part === null) {
    const last = { ...first, day: daysInMonth(first.year, first.month) };
    return { ...common, precision: 'month', readings: [{ key: 'only', first, last, due: last }] };
  }
  let chosen = partOf(first);
  // «أول الشهر» said on the 20th is the first of next month: a part of this month already past is next month's.
  if (shift === 0 && compareDates(chosen, today) < 0) chosen = partOf(monthOf(1));
  return { ...common, precision: 'day', readings: [day(chosen)] };
}

/**
 * R06 «الخميس / الخميس ده»: the next Thursday, today included. R07 «الخميس الجاي»: that Thursday when it is three or
 * more days away; within two days the user is asked which one, and the later one is the default.
 */
function weekdayPoint(point: WhenPoint, today: LocalDate): DayPoint {
  const target = WEEKDAY_NUMBER[point.weekday ?? 'sun'];
  const ahead = (target - weekdayOf(today) + 7) % 7;
  const common = { precision: 'day' as Precision, rollover_applied: false, ends_at: null };
  const qualifier = point.qualifier ?? 'plain';
  if (qualifier === 'last') {
    return {
      ...common,
      rule: 'R06',
      confidence: 1,
      readings: [day(addDays(today, -(ahead === 0 ? 7 : 7 - ahead)))],
    };
  }
  if (qualifier === 'plain' || qualifier === 'this') {
    return { ...common, rule: 'R06', confidence: 1, readings: [day(addDays(today, ahead))] };
  }
  // «الجاي» is never today: said on a Thursday, «الخميس الجاي» is a week away.
  const next = ahead === 0 ? 7 : ahead;
  const extra = qualifier === 'after_next' ? 7 : 0;
  if (next > NEAR_WEEKDAY_DAYS) {
    return { ...common, rule: 'R07', confidence: 1, readings: [day(addDays(today, next + extra))] };
  }
  const nearer = day(addDays(today, next + extra), 'nearer');
  const later = day(addDays(today, next + extra + 7), 'later');
  return { ...common, rule: 'R07', confidence: NEAR_WEEKDAY_CONFIDENCE, readings: [later, nearer] };
}

/** R01: days from the user-day. */
const DAY_WORD_OFFSET: Partial<Record<WhenPoint['anchor'], number>> = {
  tomorrow: 1,
  day_after_tomorrow: 2,
  yesterday: -1,
};

/** R01 «النهارده / بكرة / بعد بكرة / امبارح», counted from the user-day (D-037). */
function dayWordPoint(point: WhenPoint, ctx: ResolveContext, dated: boolean): DayPoint {
  const user = userDay(ctx);
  const before = user.rollover !== null;
  const common = { rule: 'R01' as RuleId, precision: 'day' as Precision, confidence: 1 };
  // D-114: a date-only «النهارده» before the rollover is the running user-day and ends at the rollover. With a time
  // it is the next time the clock shows it, so the calendar date.
  if (point.anchor === 'today') {
    if (before && !dated) {
      return {
        ...common,
        readings: [day(user.date)],
        rollover_applied: true,
        ends_at: user.rollover,
      };
    }
    return { ...common, readings: [day(user.calendar)], rollover_applied: false, ends_at: null };
  }
  const days = DAY_WORD_OFFSET[point.anchor] ?? 0;
  return {
    ...common,
    readings: [day(addDays(user.date, days))],
    rollover_applied: before,
    ends_at: null,
  };
}

/** The anchors this file resolves. */
const RELATIVE_ANCHORS = new Set<WhenPoint['anchor']>([
  'today',
  'tomorrow',
  'day_after_tomorrow',
  'yesterday',
  'weekday',
  'week',
  'month',
  'date',
]);

/**
 * True when `resolveRelative` decides the spec (T2.4-02, T2.4-03), whatever the answer. Without a day word, a part of
 * the day is decided here unless a spoken time goes with it («8 الصبح» is R03's). A range with an end is always
 * decided here: «من ٣ لـ٥» without a day word is R14's, on the next day its start can be, as with «النهارده».
 */
export function isRelative(spec: WhenSpec): boolean {
  if (RELATIVE_ANCHORS.has(spec.anchor)) return true;
  if (spec.anchor === 'none' && spec.relation === 'range' && spec.range_end !== null) return true;
  if (spec.anchor !== 'none' || spec.part_of_day === null) return false;
  return spec.part_of_day === 'work_end' || spokenTimeOf(spec) === null;
}

/** What a point says about the time of its day. */
type TimeOfDay =
  | { kind: 'none' }
  | { kind: 'clock'; time: SpokenTime }
  | { kind: 'work_end' }
  | { kind: 'part'; part: PrayerAnchoredPart };

/**
 * `rawNamesRange`: the `raw` of a range's start names the whole range («من بكرة للخميس الساعة 5»), so its words
 * would give the end's time; the start then has a time only when the model gave one.
 */
function timeOfDay(point: WhenPoint, rawNamesRange = false): TimeOfDay {
  const time = rawNamesRange && point.time === null ? null : spokenTimeOf(point);
  if (time) return { kind: 'clock', time };
  if (point.part_of_day === 'work_end') return { kind: 'work_end' };
  // R02 and R17: the prayer times and the fixed hours of `parts-of-day.ts`.
  if (isPrayerAnchoredPart(point.part_of_day)) return { kind: 'part', part: point.part_of_day };
  return { kind: 'none' };
}

/** R19 «15/3»: the span `dateSpan` found; `resolveRelative` has refused a date without one. */
function datePoint(span: DateSpan | null, today: LocalDate): DayPoint {
  const { first, last, precision } = span ?? { first: today, last: today, precision: 'day' };
  return {
    rule: 'R19',
    precision,
    confidence: 1,
    rollover_applied: false,
    ends_at: null,
    readings: [{ key: 'only', first, last, due: last }],
  };
}

/** A time log leans back: «15/3» logged in April is last March's (R19). */
const leanOf = (spec: WhenSpec) => (spec.role === 'log' ? 'back' : 'forward');

function dayPoint(
  point: WhenPoint,
  ctx: ResolveContext,
  dated: boolean,
  lean: 'forward' | 'back' = 'forward',
): DayPoint {
  const today = localDateOf(ctx.now, ctx.zone);
  if (point.anchor === 'date') return datePoint(dateSpan(point, ctx, today, lean), today);
  if (point.anchor === 'weekday') return weekdayPoint(point, today);
  if (point.anchor === 'week') return weekPoint(point, ctx, today);
  if (point.anchor === 'month') return monthPoint(point, today);
  if (point.anchor === 'none') {
    // R05 without a day word: today's.
    return {
      rule: 'R05',
      precision: 'exact',
      confidence: 1,
      rollover_applied: false,
      ends_at: null,
      readings: [day(today)],
    };
  }
  return dayWordPoint(point, ctx, dated);
}

/** Days, weeks and months of the offset move the days: «بعد الخميس بيومين» is `days: 2` on Thursday. */
function shifted(reading: DayReading, offset: WhenPoint['offset']): DayReading {
  if (!offset) return reading;
  const move = (date: LocalDate) =>
    addDays(addMonths(date, offset.months), offset.days + offset.weeks * 7);
  return {
    key: reading.key,
    first: move(reading.first),
    last: move(reading.last),
    due: move(reading.due),
  };
}

interface Candidate {
  key: string;
  at: ZonedInstant;
}

/**
 * Of the instants a time of day may be, the one to keep: the nearest that has not passed (that has, for a time log),
 * with the others as an ambiguity when one of them is also within 18 h, or always under `bare_hour_policy = ask` (R03).
 */
function choose(
  candidates: Candidate[],
  ctx: ResolveContext,
  role: WhenSpec['role'],
): { chosen: Candidate; others: Candidate[] } {
  const now = ctx.now.getTime();
  const time = (candidate: Candidate) => candidate.at.instant.getTime();
  const wanted = candidates.filter((candidate) =>
    role === 'log' ? time(candidate) <= now : time(candidate) >= now,
  );
  const pool = wanted.length > 0 ? wanted : candidates;
  const sorted = [...pool].sort((a, b) => Math.abs(time(a) - now) - Math.abs(time(b) - now));
  const [chosen, ...rest] = sorted as [Candidate, ...Candidate[]];
  const ask = ctx.time_prefs.bare_hour_policy === 'ask';
  const others = rest.filter((other) => ask || Math.abs(time(other) - now) <= AMBIGUOUS_WITHIN_MS);
  return { chosen, others };
}

/** The instants a clock time may be on `date`, one per reading of R03. */
function clockCandidates(time: SpokenTime, date: LocalDate, ctx: ResolveContext): Candidate[] {
  return clockReadings(time).map((reading) => ({
    key: reading.half,
    at: at(date, reading.minute_of_day, ctx.zone),
  }));
}

interface TimedResult {
  chosen: ZonedInstant;
  /** The other instants of the same day (R03), keyed by their half of the day. */
  others: Candidate[];
  /** A part of the day (R02, R17): its rule, confidence and window. */
  part?: PartOfDayInstant;
}

type TimedOfDay = Exclude<TimeOfDay, { kind: 'none' }>;

/** The time of day on `date`. A plain weekday whose time today has passed is next week's (R06). */
function timedOn(
  date: LocalDate,
  tod: TimedOfDay,
  ctx: ResolveContext,
  role: WhenSpec['role'],
): TimedResult {
  if (tod.kind === 'work_end') {
    return { chosen: at(date, workEnd(date, ctx), ctx.zone), others: [] };
  }
  if (tod.kind === 'part') {
    const part = partOfDayOn(tod.part, date, ctx, role);
    return { chosen: part.at, others: [], part };
  }
  const { chosen, others } = choose(clockCandidates(tod.time, date, ctx), ctx, role);
  return { chosen: chosen.at, others };
}

/** The ambiguity key of a bare hour's reading (R03): `am` or `pm`. */
const halfOfDay = (zoned: ZonedInstant, ctx: ResolveContext) =>
  toLocal(zoned.instant, ctx.zone).hour < 12 ? 'am' : 'pm';

const passed = (zoned: ZonedInstant, ctx: ResolveContext) =>
  zoned.instant.getTime() < ctx.now.getTime();

const same = (date: Date) => date;

const shiftOfZoned = (zoned: ZonedInstant) => (zoned.shift === 'exact' ? null : zoned.shift);

const dateValue = (date: LocalDate): ResolvedValue => ({ kind: 'date', date: isoDate(date) });
const rangeValue = (start: string, end: string): ResolvedValue => ({ kind: 'range', start, end });
const instantValue = (zoned: ZonedInstant | Date): ResolvedValue => ({
  kind: 'instant',
  at: (zoned instanceof Date ? zoned : zoned.instant).toISOString(),
});

/** Dates and UTC instants in ISO form sort as text; the options of one ambiguity are all of one kind. */
const sortKey = (value: ResolvedValue) =>
  value.kind === 'date'
    ? value.date
    : value.kind === 'instant'
      ? value.at
      : value.kind === 'range'
        ? value.start
        : '';

function resolution(
  point: DayPoint,
  values: { key: string; value: ResolvedValue }[],
  precision: Precision,
  extra: Partial<Resolution> = {},
): ResolveResult {
  const [first] = values as [{ key: string; value: ResolvedValue }];
  return {
    ok: true,
    resolution: {
      value: first.value,
      precision,
      rule: point.rule,
      confidence: point.confidence,
      ambiguity:
        values.length > 1
          ? {
              // In the order of time, whichever is the default: «[this one, the one after]» (R07).
              options: values
                .map(({ key, value }): AmbiguityOption => ({ key, value }))
                .sort((a, b) => sortKey(a.value).localeCompare(sortKey(b.value))),
            }
          : null,
      rollover_applied: point.rollover_applied,
      dst_shift: null,
      ...extra,
    },
  };
}

/**
 * R06 «الخميس الساعة 11» said on that Thursday: the weekday names the day, so the hour keeps the reading it has on any
 * other Thursday (11:00, the earlier of 11:00 and 23:00, R03) and is not re-read as tonight's 23:00 because 11:00 has
 * passed. Once the first reading of the hour is over, "today if today and time not past" no longer holds, and the
 * weekday is next week's. A single reading (a 1–6 hour, 12, a qualifier or a 24-hour time) is simply `over`.
 */
function firstReadingOver(
  date: LocalDate,
  tod: TimedOfDay,
  later: (date: Date) => Date,
  ctx: ResolveContext,
): boolean {
  if (tod.kind !== 'clock') return false;
  const [first] = clockCandidates(tod.time, date, ctx)
    .map((candidate) => candidate.at.instant.getTime())
    .sort((a, b) => a - b) as [number, ...number[]];
  return later(new Date(first)).getTime() < ctx.now.getTime();
}

/**
 * R06 with a bare hour when the named weekday is today, its first reading is over and a later one is still ahead
 * («الخميس الساعة 11» said Thursday at noon; 23:00 is still ahead). The default is next week's first reading; tonight is
 * the other option when it is within 18 h, or always under `bare_hour_policy = ask`, so F2.9 asks (confidence 0.6).
 * «الخميس ده» points at today: tonight is the default and next week the other option.
 */
function sameDayOrNextWeek<T>(
  spec: WhenSpec,
  tonight: T,
  nextWeek: T,
  ctx: ResolveContext,
  instantOf: (value: T) => Date = (value) => (value as ZonedInstant).instant,
): { chosen: T; others: { key: string; at: T }[] } {
  const key = (value: T) => (toLocal(instantOf(value), ctx.zone).hour < 12 ? 'am' : 'pm');
  if (spec.qualifier === 'this') {
    return { chosen: tonight, others: [{ key: key(nextWeek), at: nextWeek }] };
  }
  const near =
    ctx.time_prefs.bare_hour_policy === 'ask' ||
    instantOf(tonight).getTime() - ctx.now.getTime() <= AMBIGUOUS_WITHIN_MS;
  return { chosen: nextWeek, others: near ? [{ key: key(tonight), at: tonight }] : [] };
}

/** A point with a time of day: an instant (R01/R05/R06/R07 with «الساعة 5», «آخر النهار»). */
function resolveTimed(
  spec: WhenSpec,
  point: DayPoint,
  tod: TimedOfDay,
  ctx: ResolveContext,
): ResolveResult {
  if (!point.readings.every(isOneDay)) {
    return { ok: false, reason: 'not_implemented', feature: 'time_on_span' };
  }
  const offset = spec.offset;
  const minutes = offset ? offset.hours * 60 + offset.minutes : 0;
  // Only an offset of days, weeks or months fixes the day; «بعد المغرب بساعة» still rolls to tomorrow once past.
  const dayOffset =
    offset !== null && (offset.days !== 0 || offset.weeks !== 0 || offset.months !== 0);
  const forward = spec.anchor === 'none' || spec.anchor === 'today';
  const later = (date: Date) => new Date(date.getTime() + minutes * MINUTE);
  /** Over once its time, with the offset, has passed; a part «قبل <صلاة>» only once the adhan has. */
  const over = (result: TimedResult) =>
    later(result.part ? result.part.over : result.chosen.instant).getTime() < ctx.now.getTime();
  /** Begun, for a time log: a part once its window has started («قعدت بعد الضهر» at 12:15 is today's). */
  const begun = (result: TimedResult) =>
    later(result.part ? result.part.begun : result.chosen.instant).getTime() <= ctx.now.getTime();
  const plainWeekday =
    spec.anchor === 'weekday' &&
    (spec.qualifier === null || spec.qualifier === 'plain' || spec.qualifier === 'this');
  const timed = point.readings.map((reading) => {
    const date = shifted(reading, offset).first;
    let result = timedOn(date, tod, ctx, spec.role);
    // «آخر النهار» at 01:00 in a 18:00–02:00 shift is the end of the shift that is still running, from yesterday.
    if (tod.kind === 'work_end' && forward && spec.role !== 'log' && !offset) {
      const yesterday = addDays(date, -1);
      const end = workEnd(yesterday, ctx);
      const running = at(yesterday, end, ctx.zone);
      if (end >= 1440 && !passed(running, ctx)) result = { chosen: running, others: [] };
    }
    // «آخر النهار» once the work hours are over, or a time of today that has passed, is the next day's;
    // «الخميس الساعة 11» said on Thursday at noon is next Thursday's. A time log keeps the past.
    if (spec.role !== 'log' && !dayOffset) {
      if (forward && over(result)) result = timedOn(addDays(date, 1), tod, ctx, spec.role);
      else if (plainWeekday && over(result))
        result = timedOn(addDays(date, 7), tod, ctx, spec.role);
      else if (plainWeekday && firstReadingOver(date, tod, later, ctx)) {
        // Only the later reading is left today: both days are offered (R06 with R03).
        const nextWeek = timedOn(addDays(date, 7), tod, ctx, spec.role).chosen;
        result = sameDayOrNextWeek(spec, result.chosen, nextWeek, ctx);
      }
    }
    // A time log of a part of the day without a day word is the last one that has begun: «قعدت بعد الضهر» said at
    // 11:00 is yesterday's afternoon (a week back at most, for «بعد صلاة الجمعة»).
    if (tod.kind === 'part' && spec.role === 'log' && spec.anchor === 'none' && !dayOffset) {
      for (let back = 1; back <= 7 && !begun(result); back += 1) {
        result = timedOn(addDays(date, -back), tod, ctx, spec.role);
      }
    }
    let moved = later(result.chosen.instant);
    // «فكرني قبل المغرب» at 16:50, Maghrib 17:12: the half hour before it has begun, so now, not tomorrow.
    if (
      spec.role !== 'log' &&
      result.part &&
      moved.getTime() < ctx.now.getTime() &&
      !over(result)
    ) {
      moved = ctx.now;
    }
    return {
      key: reading.key,
      chosen: { instant: moved, shift: result.chosen.shift },
      others: result.others,
      part: result.part,
    };
  });
  const [main] = timed as [(typeof timed)[number]];
  const rule: RuleId = tod.kind === 'work_end' ? 'R05' : (main.part?.rule ?? point.rule);
  const extra: Partial<Resolution> = { rule, dst_shift: shiftOfZoned(main.chosen) };
  if (main.part) {
    // R17 outside Ramadan (0.6) lowers what the day already had, such as R07's 0.5 for a near «الخميس الجاي».
    extra.confidence = Math.min(point.confidence, main.part.confidence);
    if (main.part.window) {
      extra.window = {
        start: main.part.window.start.toISOString(),
        end: main.part.window.end.toISOString(),
      };
    }
  }
  // A time that rolled to the next day was not decided by the user-day.
  if (point.rule === 'R01' && spec.anchor === 'today') extra.rollover_applied = false;
  if (timed.length > 1) {
    // Which day (R07) is asked; the time keeps its default reading.
    const values = timed.map(({ key, chosen }) => ({ key, value: instantValue(chosen) }));
    return resolution(point, values, 'exact', extra);
  }
  if (main.others.length > 0) {
    // Which half of the day (R03), in the order of the clock.
    const values = [main.chosen, ...main.others.map((other) => other.at)].map((zoned) => ({
      key: halfOfDay(zoned, ctx),
      value: instantValue(zoned),
    }));
    return resolution(point, values, 'exact', { ...extra, confidence: BARE_HOUR_CONFIDENCE });
  }
  return resolution(point, [{ key: main.key, value: instantValue(main.chosen) }], 'exact', extra);
}

/** A point without a time of day, through its relation (R12 «قبل», R13 «لحد», «بعد»). */
/**
 * R12 «قبل X» when the day before X has passed (said on X, or «قبل بكرة» before Fajr): X is the next one, a week or a
 * month on; a day word is due when the running user-day ends, else today.
 */
function before(
  spec: WhenSpec,
  reading: DayReading,
  ctx: ResolveContext,
): { value: ResolvedValue; precision: Precision } {
  const today = localDateOf(ctx.now, ctx.zone);
  let first = reading.first;
  if (compareDates(addDays(first, -1), today) < 0) {
    if (spec.anchor === 'weekday' || spec.anchor === 'week') first = addDays(first, 7);
    else if (spec.anchor === 'month') first = addMonths(first, 1);
    else if (spec.anchor === 'date') {
      // R19 «قبل 15/3» said on 15/3 (or «قبل مارس» in March): the next such date. A year that was said stays.
      const next =
        spec.date?.year === null ? dateSpan(spec, ctx, addDays(reading.last, 1), 'forward') : null;
      if (next) first = next.first;
    } else {
      const { rollover } = userDay(ctx);
      if (rollover) return { value: instantValue(rollover), precision: 'day' };
      first = addDays(today, 1);
    }
  }
  return { value: dateValue(addDays(first, -1)), precision: 'day' };
}

function resolveDated(spec: WhenSpec, point: DayPoint, ctx: ResolveContext): ResolveResult {
  const offset = spec.offset;
  if (offset && (offset.hours !== 0 || offset.minutes !== 0)) {
    return { ok: false, reason: 'not_implemented', feature: 'hours_on_day' };
  }
  const readings = point.readings.map((reading) => shifted(reading, offset));
  const pick = (reading: DayReading): { value: ResolvedValue; precision: Precision } => {
    switch (spec.relation) {
      // R12: strictly before the day: the day before it, to its end («قبل الخميس = لحد الأربع»).
      case 'before':
        return before(spec, reading, ctx);
      case 'after':
        return { value: dateValue(addDays(reading.last, 1)), precision: 'day' };
      // R13: the day itself, inclusive; a week or a month by its due day.
      case 'by':
        return { value: dateValue(reading.due), precision: point.precision };
      case 'on':
      case 'range':
        if (isOneDay(reading))
          return { value: dateValue(reading.first), precision: point.precision };
        // R08: a task «الأسبوع الجاي» is due on the week's last workday; a meeting in it spans the week.
        if (spec.role === 'due')
          return { value: dateValue(reading.due), precision: point.precision };
        return {
          value: rangeValue(isoDate(reading.first), isoDate(reading.last)),
          precision: point.precision,
        };
    }
  };
  // D-114: «لازم أخلص ده النهارده» at 01:30 is due when the running user-day ends, never at a past midnight.
  if (
    point.ends_at &&
    spec.role !== 'log' &&
    (spec.relation === 'on' || spec.relation === 'by') &&
    !offset
  ) {
    return resolution(point, [{ key: 'only', value: instantValue(point.ends_at) }], 'day');
  }
  const picked = readings.map((reading) => ({ key: reading.key, ...pick(reading) }));
  const [main] = picked as [(typeof picked)[number]];
  return resolution(point, picked, main.precision);
}

const NO_OFFSET = { minutes: 0, hours: 0, days: 0, weeks: 0, months: 0 };

/**
 * The minutes of the day the end of a timed range may be: a bare spoken hour keeps both of its 12-hour readings,
 * since the start decides which comes first; a qualifier or a 24-hour time leaves its one reading (R03).
 */
function endMinutes(time: SpokenTime): number[] {
  if (time.clock === '24h' || time.qualifier) {
    return clockReadings(time).map((reading) => reading.minute_of_day);
  }
  const hour = time.hour % 12;
  return [hour, hour + 12].map((h) => (((h * 60 + time.offset_min) % 1440) + 1440) % 1440);
}

/** The first `weekday` on or after `from` (R14 «من الحد للخميس»: the Thursday after that Sunday). */
const onOrAfter = (from: LocalDate, weekday: WhenWeekday) =>
  addDays(from, (WEEKDAY_NUMBER[weekday] - weekdayOf(from) + 7) % 7);

/**
 * R14 «من 8 لـ10» without a day word: each reading of the start hour is its next time (its last, for a time log), as
 * for a bare «الساعة 8» (R03). The nearer is the default; the other is asked when it is also within 18 h of now, or
 * always under `bare_hour_policy = ask` (confidence 0.6). The end follows each start.
 */
function bareClockRange(
  spec: WhenSpec,
  point: DayPoint,
  time: SpokenTime,
  endTod: TimedOfDay,
  ctx: ResolveContext,
  timedFrom: (
    from: ZonedInstant,
    last: DayReading,
    endAt: TimedOfDay,
  ) => { value: ResolvedValue; shift: Resolution['dst_shift'] },
): ResolveResult {
  const today = localDateOf(ctx.now, ctx.zone);
  const now = ctx.now.getTime();
  const log = spec.role === 'log';
  const options = clockReadings(time)
    .map((reading) => {
      let date = today;
      const zoned = at(date, reading.minute_of_day, ctx.zone);
      if (!log && zoned.instant.getTime() < now) date = addDays(today, 1);
      if (log && zoned.instant.getTime() > now) date = addDays(today, -1);
      const from = at(date, reading.minute_of_day, ctx.zone);
      return { key: reading.half, from, ...timedFrom(from, day(date), endTod) };
    })
    .sort(
      (a, b) => Math.abs(a.from.instant.getTime() - now) - Math.abs(b.from.instant.getTime() - now),
    );
  const [nearer, ...rest] = options as [(typeof options)[number], ...typeof options];
  const ask = ctx.time_prefs.bare_hour_policy === 'ask';
  const others = rest.filter(
    (other) => ask || Math.abs(other.from.instant.getTime() - now) <= AMBIGUOUS_WITHIN_MS,
  );
  const extra: Partial<Resolution> = { rule: 'R14', dst_shift: nearer.shift };
  if (others.length === 0) {
    return resolution(point, [{ key: nearer.key, value: nearer.value }], 'exact', extra);
  }
  const values = [nearer, ...others].map(({ key, value }) => ({ key, value }));
  return resolution(point, values, 'exact', { ...extra, confidence: BARE_HOUR_CONFIDENCE });
}

/** R14 «من الحد للخميس», «من ٣ لـ٥», «الأسبوع الجاي كله». */
function resolveRange(spec: WhenSpec, ctx: ResolveContext): ResolveResult {
  const startTod = timeOfDay(spec, true);
  const start = dayPoint(spec, ctx, startTod.kind !== 'none', leanOf(spec));
  const end = spec.range_end;
  if (!end) {
    // A whole week or month: `whenSpecIssues` lets only a span through without an end.
    const values = start.readings.map((reading) => ({
      key: reading.key,
      value: rangeValue(isoDate(reading.first), isoDate(reading.last)),
    }));
    return resolution(start, values, start.precision, { rule: 'R14' });
  }
  const endTod = timeOfDay(end);
  if ((startTod.kind === 'none') !== (endTod.kind === 'none')) {
    return { ok: false, reason: 'not_implemented', feature: 'range_mixed' };
  }
  // «من بكرة لحد العيد»: the end is a day of `core/calendar` (R16), the first occurrence from each reading's start.
  const calendarEnds = new Map<string, LocalDate>();
  const calendarRows: CalendarDay[] = [];
  if (end.anchor === 'hijri_event') {
    for (const reading of start.readings) {
      const hit = hijriRangeEnd(end, ctx, reading.first);
      if (hit === 'unsupported') {
        return { ok: false, reason: 'not_implemented', feature: 'hijri_event_offset_hours' };
      }
      if (!hit)
        return { ok: false, reason: 'not_implemented', feature: 'hijri_event_beyond_calendar' };
      calendarEnds.set(reading.key, hit.date);
      calendarRows.push(...hit.rows);
    }
  }
  /** The range from `from` to the first end after it (R14). */
  const timedFrom = (from: ZonedInstant, last: DayReading, endAt: TimedOfDay) => {
    // The end is the first time after the start that its words may mean, that day or the next: «من ١١ لـ١» at 23:00
    // ends at 01:00. The start already chose its half of the day, so the end keeps both of its readings.
    // A part of the day ends on that day or, when it comes before the start, the next («من بعد العشا للسحور»).
    const ends =
      endAt.kind === 'work_end'
        ? [at(last.first, workEnd(last.first, ctx), ctx.zone)]
        : endAt.kind === 'part'
          ? [last.first, addDays(last.first, 1)].map(
              (date) => partOfDayOn(endAt.part, date, ctx, spec.role).at,
            )
          : [last.first, addDays(last.first, 1)].flatMap((date) =>
              endMinutes(endAt.time).map((minute) => at(date, minute, ctx.zone)),
            );
    const to =
      ends
        .filter((zoned) => zoned.instant.getTime() > from.instant.getTime())
        .sort((a, b) => a.instant.getTime() - b.instant.getTime())[0] ?? from;
    return {
      value: rangeValue(from.instant.toISOString(), to.instant.toISOString()),
      shift: shiftOfZoned(from) ?? shiftOfZoned(to),
      from,
    };
  };
  if (
    spec.anchor === 'none' &&
    spec.offset === null &&
    startTod.kind === 'clock' &&
    endTod.kind !== 'none' &&
    end.anchor === 'none'
  ) {
    return bareClockRange(spec, start, startTod.time, endTod, ctx, timedFrom);
  }
  const timedRange = (reading: DayReading) => {
    const endDay = (): DayReading => {
      // «من ٣ لـ٥»: an end with only a time, or «النهارده», is on the start's day.
      const calendarEnd = calendarEnds.get(reading.key);
      if (calendarEnd) return day(calendarEnd);
      if (end.anchor === 'none' || end.anchor === 'today') return reading;
      if (end.anchor === 'weekday' && end.weekday)
        return day(onOrAfter(reading.first, end.weekday));
      // «من 28/12 لـ 3/1»: an end date counts from the start, so it is never before it.
      if (end.anchor === 'date') {
        const span = dateSpan(end, ctx, reading.first, 'forward');
        if (span) return { key: reading.key, first: span.first, last: span.last, due: span.last };
      }
      return dayPoint(end, ctx, endTod.kind !== 'none').readings[0];
    };
    const last = endDay();
    if (startTod.kind === 'none' || endTod.kind === 'none') {
      return {
        key: reading.key,
        value: rangeValue(isoDate(reading.first), isoDate(last.last)),
        shift: null,
        from: null,
        others: [],
      };
    }
    const start = timedOn(reading.first, startTod, ctx, spec.role);
    const others = start.others.map((other) => ({
      key: other.key,
      ...timedFrom(other.at, last, endTod),
    }));
    return { key: reading.key, ...timedFrom(start.chosen, last, endTod), others };
  };
  // «من بعد الضهر للمغرب» without a day word is the next one, as «النهارده» is (R02).
  const forward = spec.anchor === 'today' || spec.anchor === 'none';
  const plainWeekday =
    spec.anchor === 'weekday' &&
    (spec.qualifier === null || spec.qualifier === 'plain' || spec.qualifier === 'this');
  const values = start.readings.map((reading) => {
    const range = timedRange(reading);
    // As for a single time (R01, R06): a meeting «النهارده من ٣ لـ٥» said at 18:00 is tomorrow's, «الخميس من ٣ لـ٥»
    // said Thursday evening next Thursday's. «الخميس من 8 لـ10» said Thursday at noon asks between next Thursday
    // 08:00 and tonight 20:00 (`sameDayOrNextWeek`). A time log keeps the past.
    const from = range.from;
    if (from && spec.role !== 'log' && spec.offset === null) {
      if (forward && passed(from, ctx)) {
        return timedRange(shifted(reading, { ...NO_OFFSET, days: 1 }));
      }
      if (plainWeekday && passed(from, ctx)) {
        return timedRange(shifted(reading, { ...NO_OFFSET, weeks: 1 }));
      }
      if (
        plainWeekday &&
        startTod.kind !== 'none' &&
        firstReadingOver(reading.first, startTod, same, ctx)
      ) {
        const nextWeek = timedRange(shifted(reading, { ...NO_OFFSET, weeks: 1 }));
        const tonight = { ...range, from };
        const { chosen, others } = sameDayOrNextWeek(
          spec,
          tonight,
          { ...nextWeek, from: nextWeek.from ?? from },
          ctx,
          (value) => value.from.instant,
        );
        return {
          ...chosen,
          others: others.map(({ key, at }) => ({
            key,
            value: at.value,
            shift: at.shift,
            from: at.from,
          })),
        };
      }
    }
    // A time log without a day word looks back: «قعدت من بعد الضهر للمغرب» said at 11:00 is yesterday's.
    if (range.from && spec.role === 'log' && spec.anchor === 'none' && spec.offset === null) {
      if (!passed(range.from, ctx)) return timedRange(shifted(reading, { ...NO_OFFSET, days: -1 }));
    }
    return range;
  });
  const [main] = values as [(typeof values)[number]];
  const precision = startTod.kind === 'none' ? 'day' : 'exact';
  const unconfirmed = calendarUnconfirmed(calendarRows);
  const extra: Partial<Resolution> = {
    rule: 'R14',
    dst_shift: main.shift,
    ...(unconfirmed ? { calendar_unconfirmed: unconfirmed } : {}),
  };
  if (values.length === 1 && main.from && main.others.length > 0) {
    // «من 8 لـ10»: which half of the day (R03), as for a single bare hour; the end follows each start.
    const halves = [{ key: halfOfDay(main.from, ctx), value: main.value }].concat(
      main.others.map((other) => ({ key: halfOfDay(other.from, ctx), value: other.value })),
    );
    return resolution(start, halves, precision, { ...extra, confidence: BARE_HOUR_CONFIDENCE });
  }
  return resolution(start, values, precision, extra);
}

/** Resolves a spec whose anchor `isRelative`; the spec has passed `whenSpecIssues`. */
export function resolveRelative(spec: WhenSpec, ctx: ResolveContext): ResolveResult {
  if (spec.recurrence !== null)
    return { ok: false, reason: 'not_implemented', feature: 'recurrence' };
  // R19: a date that no calendar day matches, such as a Hijri date outside the table.
  const today = localDateOf(ctx.now, ctx.zone);
  for (const point of [spec, spec.range_end]) {
    if (point?.anchor === 'date' && !dateSpan(point, ctx, today, leanOf(spec))) {
      return { ok: false, reason: 'not_implemented', feature: 'date_beyond_calendar' };
    }
  }
  // An end date counts from the start, so only a year that was said can put it before the start («من 1/1 لـ 5/1/2027»
  // said 10 January 2027): an inconsistent spec, which `extract.datetime` re-reads (03-ai §5.4.3 trigger 1).
  if (spec.relation === 'range' && spec.range_end?.anchor === 'date') {
    const start = dayPoint(spec, ctx, false, leanOf(spec)).readings[0].first;
    const end = dateSpan(spec.range_end, ctx, start, 'forward');
    if (end && compareDates(end.last, start) < 0) {
      return { ok: false, reason: 'invalid', issues: ['range_end_before_start'] };
    }
  }
  if (spec.relation === 'range') return resolveRange(spec, ctx);
  const tod = timeOfDay(spec);
  const point = dayPoint(spec, ctx, tod.kind !== 'none', leanOf(spec));
  if (tod.kind === 'none') return resolveDated(spec, point, ctx);
  return resolveTimed(spec, point, tod, ctx);
}
