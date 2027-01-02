// SPDX-License-Identifier: AGPL-3.0-only
// F2.4 R16 (Hijri events: «أول يوم رمضان», «بعد العيد», «في العشر الأواخر») and R21 (Egyptian public holidays:
// «بعد شم النسيم», «بعد الإجازة»). Both read only `ctx.calendar`, the `core/calendar` provider over
// `calendar_overrides`, so an owner-shifted Ramadan or a decree move confirmed by the owner wins, and neither reads
// `religious_features_enabled` (language, 02 §2.2) nor `seasons`. A date that the owner has not confirmed is flagged
// `calendar_unconfirmed` for the explanation: «حسب التقويم — أكّد بداية رمضان» or «حسب القايمة — ممكن تتغيّر بقرار».
import type { CalendarDay, ResolveContext } from './context.js';
import { isPrayerAnchoredPart, partOfDayOn } from './parts-of-day.js';
import type {
  AmbiguityOption,
  Precision,
  Resolution,
  ResolvedValue,
  ResolveResult,
} from './resolution.js';
import {
  AMBIGUOUS_WITHIN_MS,
  clockReadings,
  type SpokenTime,
  spokenTimeOf,
} from './spoken-time.js';
import type { WhenPoint, WhenSpec } from './when-spec.js';
import {
  addDays,
  addMonths,
  compareDates,
  daysBetween,
  fromLocal,
  isoDate,
  type LocalDate,
  localDateOf,
  parseIsoDate,
  weekdayOf,
  type ZonedInstant,
} from './zone.js';

type HijriEvent = NonNullable<WhenSpec['hijri_event']>;

/** R16: «العيد» alone is ambiguous when both Eids start within this many days. */
export const WHICH_EID_DAYS = 60;
/** R21: «الإجازة» alone is ambiguous when a second holiday starts within this many days. */
export const WHICH_HOLIDAY_DAYS = 14;
/** The confidence of the default reading when the user must choose. */
const AMBIGUOUS_CONFIDENCE = 0.5;
/** R03: the confidence of a bare 7–11 whose two readings are both offered. */
const BARE_HOUR_CONFIDENCE = 0.6;
/** How far ahead an event is looked for: past a whole Hijri year and an Eid. */
const LOOK_BACK_DAYS = 40;
const LOOK_AHEAD_DAYS = 400;

/** The days a reading names, inclusive. */
interface Span {
  key: string;
  start: LocalDate;
  end: LocalDate;
  rows: CalendarDay[];
}

const SPAN_EVENTS: ReadonlySet<HijriEvent> = new Set(['ramadan', 'ramadan_last_ten']);

const today = (ctx: ResolveContext) => localDateOf(ctx.now, ctx.zone);

function upcomingDays(ctx: ResolveContext): CalendarDay[] {
  const from = today(ctx);
  return ctx.calendar.days(addDays(from, -LOOK_BACK_DAYS), addDays(from, LOOK_AHEAD_DAYS));
}

/** The days of `event` in each row of the calendar, in date order. */
function eventSpans(event: HijriEvent, days: readonly CalendarDay[]): Span[] {
  const of = (kind: CalendarDay['kind']) => days.filter((day) => day.kind === kind);
  const span = (key: string, row: CalendarDay, start = row.start, end = row.end): Span => ({
    key,
    start,
    end,
    rows: [row],
  });
  switch (event) {
    case 'ramadan':
      return of('ramadan').map((row) => span(event, row));
    case 'ramadan_start':
      return of('ramadan').map((row) => span(event, row, row.start, row.start));
    case 'ramadan_end':
      return of('ramadan').map((row) => span(event, row, row.end, row.end));
    // The last ten nights: from the 21st of Ramadan to its last day.
    case 'ramadan_last_ten':
      return of('ramadan').map((row) => span(event, row, addDays(row.start, 20), row.end));
    case 'eid_fitr':
    case 'eid_adha':
      return of(event).map((row) => span(event, row));
    case 'eid':
      return [...of('eid_fitr'), ...of('eid_adha')]
        .sort((a, b) => compareDates(a.start, b.start))
        .map((row) => span(row.kind, row));
  }
}

/**
 * Which occurrence a phrase means. A span («في رمضان») or what comes after an event («بعد العيد») may be the running
 * one; a day of it («أول يوم رمضان», «قبل العيد») is the next one that has not begun.
 */
function upcoming(spans: Span[], from: LocalDate, running: boolean): Span[] {
  return spans.filter((span) => compareDates(running ? span.end : span.start, from) >= 0);
}

/** The `calendar_unconfirmed` flag of the rows a day came from; R14 ranges with a Hijri end use it too. */
export const calendarUnconfirmed = (rows: readonly CalendarDay[]) => {
  const unconfirmed = rows.filter((row) => !row.confirmed && row.source !== 'user');
  if (unconfirmed.length === 0) return undefined;
  return unconfirmed.some((row) => row.source === 'curated') ? 'curated' : 'computed';
};

function resolution(
  value: ResolvedValue,
  precision: Precision,
  rule: 'R16' | 'R21',
  rows: readonly CalendarDay[],
  options: AmbiguityOption[] = [],
): ResolveResult {
  const resolved: Resolution = {
    value,
    precision,
    rule,
    confidence: options.length > 1 ? AMBIGUOUS_CONFIDENCE : 1,
    ambiguity: options.length > 1 ? { options } : null,
    rollover_applied: false,
    dst_shift: null,
  };
  const unconfirmed = calendarUnconfirmed(rows);
  if (unconfirmed) resolved.calendar_unconfirmed = unconfirmed;
  return { ok: true, resolution: resolved };
}

const dateValue = (date: LocalDate): ResolvedValue => ({ kind: 'date', date: isoDate(date) });
const rangeValue = (start: LocalDate, end: LocalDate): ResolvedValue => ({
  kind: 'range',
  start: isoDate(start),
  end: isoDate(end),
});

/** The day offset of «قبل رمضان بأسبوع»; null when it has hours or minutes, which no day rule takes. */
function shiftOf(offset: WhenSpec['offset']): ((date: LocalDate) => LocalDate) | null {
  if (!offset) return (date) => date;
  if (offset.hours !== 0 || offset.minutes !== 0) return null;
  return (date) => addDays(addMonths(date, offset.months), offset.days + offset.weeks * 7);
}

/** One reading of a Hijri event as the stored value, through the relation. */
function valueOf(
  span: Span,
  event: HijriEvent,
  spec: WhenSpec,
  shift: (date: LocalDate) => LocalDate,
): { value: ResolvedValue; precision: Precision } {
  switch (spec.relation) {
    // R12: strictly before: the day before.
    case 'before':
      return {
        value: dateValue(spec.offset ? shift(span.start) : addDays(span.start, -1)),
        precision: 'day',
      };
    // R13: the day itself, inclusive; a span by its first day.
    case 'by':
      return { value: dateValue(shift(span.start)), precision: 'day' };
    // «بعد العيد» = the day after the Eid, a loose week; «بعد العيد بيومين» = two days after it.
    case 'after':
      return spec.offset
        ? { value: dateValue(shift(span.end)), precision: 'day' }
        : { value: dateValue(addDays(span.end, 1)), precision: 'week' };
    case 'on':
    case 'range':
      return SPAN_EVENTS.has(event)
        ? { value: rangeValue(shift(span.start), shift(span.end)), precision: 'day' }
        : { value: dateValue(shift(span.start)), precision: 'day' };
  }
}

/**
 * The last day of a range whose end names a Hijri event, as «لحد» names it (R13: the day itself, a span by its first
 * day): «من أول رمضان لحد العيد» ends on the first day of the Eid, «من بكرة لحد رمضان» on the first day of Ramadan,
 * «لحد آخر رمضان» on its last. The first occurrence on or after `from`, the range's first day. Null beyond the
 * calendar; `unsupported` for an offset in hours. The relative ranges of R14 (`relative.ts`) call it too.
 */
export function hijriRangeEnd(
  point: WhenPoint,
  ctx: ResolveContext,
  from: LocalDate,
): { date: LocalDate; rows: CalendarDay[] } | 'unsupported' | null {
  if (point.hijri_event === null) return null;
  const shift = shiftOf(point.offset);
  if (!shift) return 'unsupported';
  const [span] = upcoming(eventSpans(point.hijri_event, upcomingDays(ctx)), from, false);
  return span ? { date: shift(span.start), rows: span.rows } : null;
}

type Refused = Extract<ResolveResult, { ok: false }>;

/** The day `eventDay` found, and whether the calendar row behind it is unconfirmed. */
interface EventDay {
  date: LocalDate;
  unconfirmed: Resolution['calendar_unconfirmed'];
}

const withTime = (): Refused => ({
  ok: false,
  reason: 'not_implemented',
  feature: 'hijri_event_with_time',
});

/**
 * The one day a Hijri event names, for a time on it (T2.4-03, T2.4-04): only when the event resolves to exactly one
 * day (precision `day`) with nothing to ask. A span («في رمضان بعد الفطار» is a recurrence), the loose week of «بعد
 * العيد», a range, a recurrence or a time log is not built yet, so F2.9 asks (`hijri_event_with_time`).
 */
function eventDay(spec: WhenSpec, ctx: ResolveContext): EventDay | Refused {
  const supported = spec.role !== 'log' && spec.relation !== 'range' && spec.recurrence === null;
  if (!supported) return withTime();
  const day = hijriEventDays(spec, ctx);
  if (!day.ok) return day;
  const { value, ambiguity, precision, calendar_unconfirmed } = day.resolution;
  const date = value.kind === 'date' ? parseIsoDate(value.date) : null;
  if (!date || ambiguity !== null || precision !== 'day') return withTime();
  return { date, unconfirmed: calendar_unconfirmed };
}

const dstShiftOf = (zoned: ZonedInstant) => (zoned.shift === 'exact' ? null : zoned.shift);

/**
 * R16 with a part of the day (R02/R17, T2.4-03): «أول يوم رمضان بعد الفطار» is that day's Maghrib + 45 min. A part
 * that has already passed on the event's day is refused (`hijri_event_part_passed`): the event is the next one from
 * the calendar's point of view, but its evening is over, and no later reading of the phrase exists to offer.
 */
function hijriDayWithPart(spec: WhenSpec, ctx: ResolveContext): ResolveResult {
  const part = spec.part_of_day;
  if (!isPrayerAnchoredPart(part)) return withTime();
  const day = eventDay(spec, ctx);
  if ('ok' in day) return day;
  const at = partOfDayOn(part, day.date, ctx, spec.role);
  if (at.at.instant.getTime() <= ctx.now.getTime()) {
    return { ok: false, reason: 'not_implemented', feature: 'hijri_event_part_passed' };
  }
  const resolved: Resolution = {
    value: { kind: 'instant', at: at.at.instant.toISOString() },
    precision: 'exact',
    rule: at.rule,
    confidence: at.confidence,
    ambiguity: null,
    rollover_applied: false,
    dst_shift: dstShiftOf(at.at),
  };
  if (at.window) {
    resolved.window = { start: at.window.start.toISOString(), end: at.window.end.toISOString() };
  }
  if (day.unconfirmed) resolved.calendar_unconfirmed = day.unconfirmed;
  return { ok: true, resolution: resolved };
}

/**
 * R16 with a clock time (R03): «أول يوم رمضان الساعة 5» is 17:00 on that day. The hour is read by `spokenTimeOf`, so
 * the words of `raw` count when the model left `time` empty (T2.4-04). The event fixes the day, so a bare 7–11 keeps
 * both readings on it; the earlier is the default, and the other is asked when it is also within 18 h of now, or
 * always under `bare_hour_policy = ask` (confidence 0.6), as for a bare «الساعة 8». When the earlier reading is
 * already over on the event's day («أول يوم رمضان الساعة 11» said that day at noon), the phrase is refused
 * (`hijri_event_time_passed`) rather than re-read as 23:00, as a part of the day already over is.
 */
function hijriDayWithClock(spec: WhenSpec, time: SpokenTime, ctx: ResolveContext): ResolveResult {
  const day = eventDay(spec, ctx);
  if ('ok' in day) return day;
  const now = ctx.now.getTime();
  const readings = clockReadings(time)
    .map((reading) => ({
      key: reading.half,
      at: fromLocal(
        {
          ...day.date,
          hour: Math.floor(reading.minute_of_day / 60),
          minute: reading.minute_of_day % 60,
        },
        ctx.zone,
      ),
    }))
    .sort((a, b) => a.at.instant.getTime() - b.at.instant.getTime());
  // The event fixes the day, so the hour keeps the reading it has on any other day: once that first reading is over
  // there is no later occurrence of the phrase to offer, and tonight's 23:00 is not taken silently. F2.9 asks.
  const [chosen, ...rest] = readings as [(typeof readings)[number], ...typeof readings];
  if (chosen.at.instant.getTime() <= now) {
    return { ok: false, reason: 'not_implemented', feature: 'hijri_event_time_passed' };
  }
  const ask = ctx.time_prefs.bare_hour_policy === 'ask';
  const others = rest.filter(
    (other) => ask || other.at.instant.getTime() - now <= AMBIGUOUS_WITHIN_MS,
  );
  const options = [chosen, ...others].map(({ key, at }): AmbiguityOption => ({
    key,
    value: { kind: 'instant', at: at.instant.toISOString() },
  }));
  const resolved: Resolution = {
    value: { kind: 'instant', at: chosen.at.instant.toISOString() },
    precision: 'exact',
    rule: 'R16',
    confidence: options.length > 1 ? BARE_HOUR_CONFIDENCE : 1,
    ambiguity: options.length > 1 ? { options } : null,
    rollover_applied: false,
    dst_shift: dstShiftOf(chosen.at),
  };
  if (day.unconfirmed) resolved.calendar_unconfirmed = day.unconfirmed;
  return { ok: true, resolution: resolved };
}

/** R16: a spec with `anchor: 'hijri_event'`. */
export function resolveHijriEvent(spec: WhenSpec, ctx: ResolveContext): ResolveResult {
  if (spec.hijri_event === null) {
    return { ok: false, reason: 'invalid', issues: ['hijri_event_mismatch'] };
  }
  // The hour of «أول يوم رمضان الساعة 5» is in `raw` even when the model left `time` empty: it is never dropped.
  const time = spokenTimeOf(spec);
  if (time) return hijriDayWithClock(spec, time, ctx);
  if (spec.part_of_day !== null) return hijriDayWithPart(spec, ctx);
  return hijriEventDays(spec, ctx);
}

/** R16 without a time of day: the days of the event (precision `day`, or a week for «بعد العيد»). */
function hijriEventDays(spec: WhenSpec, ctx: ResolveContext): ResolveResult {
  const event = spec.hijri_event;
  if (event === null) return { ok: false, reason: 'invalid', issues: ['hijri_event_mismatch'] };
  if (spec.recurrence !== null) {
    return { ok: false, reason: 'not_implemented', feature: 'hijri_event_recurrence' };
  }
  const shift = shiftOf(spec.offset);
  if (!shift) return { ok: false, reason: 'not_implemented', feature: 'hijri_event_offset_hours' };
  const from = today(ctx);
  const days = upcomingDays(ctx);
  const running = spec.relation === 'after' || SPAN_EVENTS.has(event);
  const spans = upcoming(eventSpans(event, days), from, running);
  const [first] = spans;
  if (!first)
    return { ok: false, reason: 'not_implemented', feature: 'hijri_event_beyond_calendar' };

  if (spec.relation === 'range' && spec.range_end !== null) {
    const endEvent = spec.range_end.hijri_event;
    if (endEvent === null) {
      return { ok: false, reason: 'not_implemented', feature: 'hijri_event_range_end' };
    }
    const end = hijriRangeEnd(spec.range_end, ctx, first.start);
    if (end === 'unsupported') {
      return { ok: false, reason: 'not_implemented', feature: 'hijri_event_offset_hours' };
    }
    if (!end)
      return { ok: false, reason: 'not_implemented', feature: 'hijri_event_beyond_calendar' };
    return resolution(rangeValue(first.start, end.date), 'day', 'R16', [
      ...first.rows,
      ...end.rows,
    ]);
  }

  // «العيد» alone: the next Eid, unless the other one also starts within 60 days.
  if (event === 'eid') {
    const next = new Map<string, Span>();
    for (const span of spans) if (!next.has(span.key)) next.set(span.key, span);
    const close = [...next.values()].filter(
      (span) => daysBetween(from, span.start) <= WHICH_EID_DAYS,
    );
    if (close.length > 1) {
      const options = close.map((span) => ({
        key: span.key,
        value: valueOf(span, event, spec, shift).value,
      }));
      const { value, precision } = valueOf(first, event, spec, shift);
      return resolution(
        value,
        precision,
        'R16',
        close.flatMap((span) => span.rows),
        options,
      );
    }
  }
  const { value, precision } = valueOf(first, event, spec, shift);
  return resolution(value, precision, 'R16', first.rows);
}

/** R21: which holiday was named. `holiday` is a `HolidayKey` of `core/calendar`; null is an unnamed «الإجازة». */
export interface HolidayQuery {
  holiday: string | null;
  /**
   * «يوم شم النسيم» = on · «قبل إجازة ٦ أكتوبر» = before · «لحد العيد» = by · «بعد شم النسيم» = after, the next day;
   * «بعد الإجازة» (unnamed) = after, the first workday after the holiday block.
   */
  relation: 'on' | 'before' | 'by' | 'after';
}

const HOLIDAY_KINDS: ReadonlySet<CalendarDay['kind']> = new Set([
  'public_holiday',
  'eid_fitr',
  'eid_adha',
]);

/** Holidays that touch or follow each other («وقفة عرفات» and the Eid) are one block. */
function blocks(days: readonly CalendarDay[]): Span[] {
  const result: Span[] = [];
  for (const day of days) {
    const last = result.at(-1);
    if (last && compareDates(day.start, addDays(last.end, 1)) <= 0) {
      if (compareDates(day.end, last.end) > 0) last.end = day.end;
      last.rows.push(day);
    } else {
      result.push({ key: day.key ?? day.name, start: day.start, end: day.end, rows: [day] });
    }
  }
  return result;
}

/** «بعد الإجازة»: the first workday (by the effective `work_days`, D-097) after the block that is not a holiday. */
function firstWorkdayAfter(
  block: Span,
  holidays: readonly CalendarDay[],
  ctx: ResolveContext,
): LocalDate {
  const isHoliday = (date: LocalDate) =>
    holidays.some((day) => compareDates(day.start, date) <= 0 && compareDates(day.end, date) >= 0);
  let date = addDays(block.end, 1);
  // A week without work days is refused by the settings; two weeks bound the search anyway.
  for (let step = 0; step < 14; step += 1) {
    if (ctx.work_week.work_days.includes(weekdayOf(date)) && !isHoliday(date)) return date;
    date = addDays(date, 1);
  }
  return addDays(block.end, 1);
}

function holidayValue(
  span: Span,
  query: HolidayQuery,
  holidays: readonly CalendarDay[],
  ctx: ResolveContext,
) {
  switch (query.relation) {
    case 'before':
      return dateValue(addDays(span.start, -1));
    // «بعد شم النسيم» is the next day (AC12); only an unnamed «بعد الإجازة» waits for the first workday.
    case 'after':
      return dateValue(
        query.holiday === null ? firstWorkdayAfter(span, holidays, ctx) : addDays(span.end, 1),
      );
    case 'on':
    case 'by':
      return dateValue(span.start);
  }
}

/**
 * R21: a named Egyptian holiday or an unnamed «الإجازة», from the `public_holiday` and Eid rows of `ctx.calendar`.
 * WhenSpec v1 has no field for a holiday, so the pipeline cannot call this yet: a v2 `anchor: 'holiday'` with
 * `holiday: HolidayKey | null` would map onto `HolidayQuery` one to one.
 */
export function resolveHoliday(query: HolidayQuery, ctx: ResolveContext): ResolveResult {
  const from = today(ctx);
  const holidays = upcomingDays(ctx).filter((day) => HOLIDAY_KINDS.has(day.kind));
  const running = query.relation === 'after';
  if (query.holiday !== null) {
    const named = holidays
      .filter((day) => (day.key ?? day.kind) === query.holiday)
      .map((day) => ({
        key: query.holiday as string,
        start: day.start,
        end: day.end,
        rows: [day],
      }));
    const [span] = upcoming(named, from, running);
    if (!span) return { ok: false, reason: 'not_implemented', feature: 'holiday_beyond_calendar' };
    return resolution(holidayValue(span, query, holidays, ctx), 'day', 'R21', span.rows);
  }
  const next = upcoming(blocks(holidays), from, running);
  const [first] = next;
  if (!first) return { ok: false, reason: 'not_implemented', feature: 'holiday_beyond_calendar' };
  const close = next.filter((span) => daysBetween(from, span.start) <= WHICH_HOLIDAY_DAYS);
  const options =
    close.length > 1
      ? close.map((span) => ({ key: span.key, value: holidayValue(span, query, holidays, ctx) }))
      : [];
  return resolution(holidayValue(first, query, holidays, ctx), 'day', 'R21', first.rows, options);
}
