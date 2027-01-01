// SPDX-License-Identifier: AGPL-3.0-only
// Recurring tasks and Dawwen events (E4 F4.3 Behavior 3, T4.3-04): a series is an item with an RRULE (`rrule.ts`),
// and its occurrences exist only as the output of `expand()` until one needs its own state. `expand(series, overrides,
// range)` applies the skipped, moved and edited occurrences (`item_occurrence_overrides`) and is pure, so a device and
// the server show the same calendar; views, `calendar.busy` and capacity expand only the range they show.
//
// The rule is evaluated on the civil days of the owner's zone (`rrule.ts`), so an occurrence keeps its wall-clock time
// across Egypt's clock changes: a time that the spring change skips moves to the first valid minute, a time that the
// autumn change repeats takes the first one (F2.4 Behavior 5; `recurrence.test.ts` has the DST fixtures). This is why
// Dawwen does not use the `rrule` package: its TZID support returns "floating" dates that each caller must convert,
// and a Cairo 00:30 occurrence on the night of the spring change comes out an hour off unless that conversion is
// right everywhere (T4.3-04 "verify `rrule` tz behaviour"; the answer is recorded in 02 §7.3).
//
// Also here: the Egyptian presets of the picker («كل يوم شغل» = the owner's work days, D-097), the split of a series for
// «دي والجاية», and which occurrence comes next after one is completed, by the rule or «من آخر مرة».
import { type OccurrenceFields, dayOccurrenceKey } from '../items.js';
import type { WorkWeek } from '../settings/work-week.js';
import {
  formatRRule,
  type Occurrence,
  type OccurrenceOptions,
  occurrencesFrom,
  parseRRule,
  type RecurrenceRule,
  type RecurrenceSeries,
  recurrenceDays,
} from './rrule.js';
import type { WhenWeekday } from './when-spec.js';
import {
  addDays,
  addMonths,
  compareDates,
  fromLocal,
  isoDate,
  type LocalDate,
  localDateOf,
  parseIsoDate,
  toLocal,
  weekdayOf,
} from './zone.js';

const WEEKDAYS: readonly WhenWeekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// ── A series from its item ───────────────────────────────────────────────────────────────────────────────────────────

/** The columns of an `items` row that make its series (02 §2.4). */
export interface SeriesItem {
  rrule: string | null;
  due_at: string | null;
  due_date: string | null;
  start_at: string | null;
  end_at: string | null;
  all_day: boolean;
}

/** A series with the length of each occurrence: an event's `end_at − start_at`; null for a task. */
export interface ItemSeries extends RecurrenceSeries {
  duration_ms: number | null;
}

/**
 * The series of an item with an `rrule`, read in `zone`: RFC 5545 DTSTART is the event's `start_at` or the task's
 * `due_at` (an occurrence at that wall-clock time), or its `due_date` / an all-day event's day (a day series). Null for
 * an item without a rule or without a start.
 */
export function seriesOfItem(item: SeriesItem, zone: string): ItemSeries | null {
  if (item.rrule === null) return null;
  const startAt = item.start_at ?? item.due_at;
  if (startAt !== null && !item.all_day) {
    const local = toLocal(new Date(startAt), zone);
    const duration_ms =
      item.start_at !== null && item.end_at !== null
        ? new Date(item.end_at).getTime() - new Date(item.start_at).getTime()
        : null;
    return {
      rrule: item.rrule,
      start: { year: local.year, month: local.month, day: local.day },
      time: { kind: 'clock', hour: local.hour, minute: local.minute },
      duration_ms,
    };
  }
  const day =
    item.all_day && item.start_at !== null
      ? localDateOf(new Date(item.start_at), zone)
      : item.due_date === null
        ? null
        : parseIsoDate(item.due_date);
  if (day === null) return null;
  return { rrule: item.rrule, start: day, time: { kind: 'day' }, duration_ms: null };
}

// ── Keys ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * An occurrence's key (RFC 5545 RECURRENCE-ID, `items.original_start`, `item_occurrence_overrides.original_start`): its
 * instant by the rule, or for a day series its day at 00:00 UTC, so that it does not move with the owner's zone.
 */
export const occurrenceKey = (occurrence: Occurrence): string =>
  occurrence.at === null ? dayOccurrenceKey(isoDate(occurrence.date)) : occurrence.at.toISOString();

/** The rule's occurrence at `key`, or null when the rule has none there (a stale override, a changed rule). */
export function occurrenceAt(
  series: RecurrenceSeries,
  key: string,
  zone: string,
  options: OccurrenceOptions = {},
): Occurrence | null {
  const instant = new Date(key);
  if (Number.isNaN(instant.getTime())) return null;
  // A day key is a UTC day: search from noon of that day in the zone, so the zone cannot move it to another day.
  const from =
    series.time.kind === 'day'
      ? fromLocal({ ...utcDay(instant), hour: 12, minute: 0 }, zone).instant
      : instant;
  for (const occurrence of occurrencesFrom(series, from, zone, options)) {
    return occurrenceKey(occurrence) === key ? occurrence : null;
  }
  return null;
}

const utcDay = (instant: Date): LocalDate => ({
  year: instant.getUTCFullYear(),
  month: instant.getUTCMonth() + 1,
  day: instant.getUTCDate(),
});

// ── Expansion ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A row of `item_occurrence_overrides`, as `expand()` reads it. */
export interface OccurrenceOverride {
  original_start: string;
  new_start_at: string | null;
  new_end_at: string | null;
  cancelled: boolean;
  fields: OccurrenceFields;
  materialized_item_id: string | null;
  deleted_at: string | null;
}

export interface ExpandedOccurrence {
  /** `occurrenceKey`: the RECURRENCE-ID. */
  key: string;
  /** The day of the rule. */
  date: LocalDate;
  /** Where it is now: the moved time, else the rule's. Null for a day occurrence that was not moved to a time. */
  start: Date | null;
  end: Date | null;
  /** The day it is on now, in the zone. */
  day: LocalDate;
  /** True when an override moved it. */
  moved: boolean;
  /** What the override changes of the series (title, location, notes, priority). */
  fields: OccurrenceFields;
  /** Its own `items` row, when it has one. */
  materialized_item_id: string | null;
  /** The rule's clock time fell in a DST gap or overlap that day (F2.4 Behavior 5). */
  dst_shift: Occurrence['dst_shift'];
}

export interface Expansion {
  /** In order of `start` (a day occurrence at the start of its day). Skipped occurrences are absent. */
  occurrences: ExpandedOccurrence[];
  /**
   * Live overrides whose key the rule no longer has (the series' time or rule changed): the «مواعيد اتغيرت» list (F4.3
   * edge cases), which the owner keeps or drops. A moved one keeps its explicit time (RFC 5545) and is still listed.
   */
  orphans: OccurrenceOverride[];
}

export interface ExpandOptions extends OccurrenceOptions {
  /** Occurrences that have their own row without an override that says so: their key and their item id. */
  materialized?: readonly { original_start: string; id: string }[];
}

/** A half-open span `[from, to)`. */
export interface ExpandRange {
  from: Date;
  to: Date;
}

/** The longest occurrence `expand` looks back for: one that started before the range can still reach into it. */
const LOOKBACK_MS = 2 * 86_400_000;

/**
 * The occurrences of `series` that touch `range`, in `zone`, with `overrides` applied: a cancelled one is absent, a
 * moved one is where it was moved (also into the range from outside it), an edited one carries its `fields`. Pure; no
 * row is written per occurrence (F4.3 Behavior 3, AC 8).
 */
export function expand(
  series: ItemSeries,
  overrides: readonly OccurrenceOverride[],
  range: ExpandRange,
  zone: string,
  options: ExpandOptions = {},
): Expansion {
  if (!(range.from.getTime() <= range.to.getTime())) throw new RangeError('Invalid range');
  const live = new Map(
    overrides
      .filter((override) => override.deleted_at === null)
      .map((override) => [normalKey(override.original_start), override] as const),
  );
  const materialized = new Map(
    (options.materialized ?? []).map((row) => [normalKey(row.original_start), row.id] as const),
  );
  const found = new Map<string, ExpandedOccurrence>();
  const add = (occurrence: Occurrence) => {
    const key = occurrenceKey(occurrence);
    const shown = place(series, occurrence, key, live.get(key), materialized.get(key), zone);
    if (shown && touches(shown, range, zone)) found.set(key, shown);
  };

  const lookback = Math.max(series.duration_ms ?? 0, 0) + LOOKBACK_MS;
  for (const occurrence of occurrencesFrom(
    series,
    new Date(range.from.getTime() - lookback),
    zone,
    options,
  )) {
    if (
      occurrence.at === null
        ? startOfDay(occurrence.date, zone) >= range.to
        : occurrence.at >= range.to
    )
      break;
    add(occurrence);
  }

  const orphans: OccurrenceOverride[] = [];
  for (const [key, override] of live) {
    const occurrence = occurrenceAt(series, key, zone, options);
    if (!occurrence) {
      orphans.push(override);
      continue;
    }
    // Moved into the range from outside it.
    if (override.new_start_at !== null && !found.has(key)) add(occurrence);
  }
  const occurrences = [...found.values()].sort(
    (a, b) => sortTime(a, zone) - sortTime(b, zone) || a.key.localeCompare(b.key),
  );
  return { occurrences, orphans };
}

const normalKey = (key: string) => new Date(key).toISOString();

const startOfDay = (date: LocalDate, zone: string) =>
  fromLocal({ ...date, hour: 0, minute: 0 }, zone).instant;

const sortTime = (occurrence: ExpandedOccurrence, zone: string) =>
  (occurrence.start ?? startOfDay(occurrence.day, zone)).getTime();

function place(
  series: ItemSeries,
  occurrence: Occurrence,
  key: string,
  override: OccurrenceOverride | undefined,
  materializedId: string | undefined,
  zone: string,
): ExpandedOccurrence | null {
  if (override?.cancelled) return null;
  const movedStart = override?.new_start_at ? new Date(override.new_start_at) : null;
  const start = movedStart ?? occurrence.at;
  const ruleEnd =
    start !== null && series.duration_ms !== null
      ? new Date(start.getTime() + series.duration_ms)
      : null;
  const end = override?.new_end_at ? new Date(override.new_end_at) : ruleEnd;
  return {
    key,
    date: occurrence.date,
    start,
    end,
    day: start === null ? occurrence.date : localDateOf(start, zone),
    moved: movedStart !== null,
    fields: override?.fields ?? {},
    materialized_item_id: override?.materialized_item_id ?? materializedId ?? null,
    dst_shift: occurrence.dst_shift,
  };
}

function touches(occurrence: ExpandedOccurrence, { from, to }: ExpandRange, zone: string): boolean {
  if (occurrence.start === null) {
    const dayStart = startOfDay(occurrence.day, zone);
    const dayEnd = startOfDay(addDays(occurrence.day, 1), zone);
    return dayStart < to && dayEnd > from;
  }
  if (occurrence.end !== null && occurrence.end > occurrence.start) {
    return occurrence.start < to && occurrence.end > from;
  }
  return occurrence.start >= from && occurrence.start < to;
}

// ── Presets (F4.3 Behavior 3, T4.3-08's picker) ─────────────────────────────────────────────────────────────────────

export type RecurrenceUnit = 'day' | 'week' | 'month' | 'year';

/** The picker's presets. `workdays` is «كل يوم شغل»; `after_completion` is «كل 3 أيام من آخر مرة». */
export type RecurrencePreset =
  | { kind: 'daily' }
  | { kind: 'workdays' }
  | { kind: 'weekly'; days: readonly WhenWeekday[] }
  | { kind: 'monthly_first' }
  | { kind: 'monthly_last' }
  | { kind: 'yearly' }
  | { kind: 'after_completion'; every: number; unit: RecurrenceUnit };

/** What a preset needs: the series' first day, the owner's work days (D-097) and first day of the week (D-036). */
export interface PresetContext {
  start: LocalDate;
  work_week: Pick<WorkWeek, 'work_days'>;
  /** 0 is Sunday; Saturday (6) by default. */
  week_start: number;
}

const FREQ_OF_UNIT = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' } as const;

const emptyRule = (freq: RecurrenceRule['freq'], wkst: WhenWeekday): RecurrenceRule => ({
  freq,
  interval: 1,
  byday: [],
  bymonthday: [],
  bymonth: [],
  wkst,
  count: null,
  until: null,
  from: 'start',
});

/**
 * The canonical RRULE of a preset for a series that starts on `start`. «كل يوم شغل» writes out the owner's work days
 * (`effectiveWorkWeek(...).work_days`, D-097): every day by default, so it is `FREQ=DAILY` until the owner sets days off,
 * and `FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH` with Friday and Saturday off. A change of days off later changes new series
 * only; a series keeps the rule it was given (RFC 5545).
 */
export function presetRule(preset: RecurrencePreset, context: PresetContext): string {
  const wkst = WEEKDAYS[context.week_start] ?? 'sat';
  switch (preset.kind) {
    case 'daily':
      return formatRRule(emptyRule('daily', wkst));
    case 'workdays': {
      const days = [...new Set(context.work_week.work_days)].sort((a, b) => a - b);
      if (days.length === 0) throw new RangeError('A week without work days');
      if (days.length === 7) return formatRRule(emptyRule('daily', wkst));
      return formatRRule({
        ...emptyRule('weekly', wkst),
        byday: days.map((day) => WEEKDAYS[day] as WhenWeekday),
      });
    }
    case 'weekly': {
      const byday =
        preset.days.length > 0 ? [...preset.days] : [WEEKDAYS[weekdayOf(context.start)]!];
      return formatRRule({ ...emptyRule('weekly', wkst), byday });
    }
    case 'monthly_first':
      return formatRRule({ ...emptyRule('monthly', wkst), bymonthday: [1] });
    case 'monthly_last':
      return formatRRule({ ...emptyRule('monthly', wkst), bymonthday: [-1] });
    case 'yearly':
      return formatRRule({
        ...emptyRule('yearly', wkst),
        bymonth: [context.start.month],
        bymonthday: [context.start.day],
      });
    case 'after_completion': {
      if (!Number.isInteger(preset.every) || preset.every < 1 || preset.every > 9999)
        throw new RangeError(`Invalid interval: ${preset.every}`);
      return formatRRule({
        ...emptyRule(FREQ_OF_UNIT[preset.unit], wkst),
        interval: preset.every,
        from: 'completion',
      });
    }
  }
}

/** The preset a stored rule is, for the picker; `custom` when it is none of them. */
export function presetOf(
  rrule: string,
  context: PresetContext,
): RecurrencePreset | { kind: 'custom' } {
  // A stored rule writes WKST only where it changes the occurrences, so it is read in the owner's week, as written.
  const wkst = WEEKDAYS[context.week_start] ?? 'sat';
  const canonicalOf = (text: string) => {
    const parsed = parseRRule(text);
    return formatRRule(/WKST=/i.test(text) ? parsed : { ...parsed, wkst });
  };
  const rule = parseRRule(rrule);
  const canonical = canonicalOf(rrule);
  const same = (preset: RecurrencePreset) => canonicalOf(presetRule(preset, context)) === canonical;
  if (rule.from === 'completion') {
    const unit = (Object.keys(FREQ_OF_UNIT) as RecurrenceUnit[]).find(
      (one) => FREQ_OF_UNIT[one] === rule.freq,
    )!;
    const preset = { kind: 'after_completion', every: rule.interval, unit } as const;
    return same(preset) ? preset : { kind: 'custom' };
  }
  // «كل يوم» before «كل يوم شغل»: with no day off (D-097) both are `FREQ=DAILY`, and the owner said every day.
  const candidates: RecurrencePreset[] = [
    { kind: 'daily' },
    { kind: 'workdays' },
    { kind: 'weekly', days: rule.byday },
    { kind: 'monthly_first' },
    { kind: 'monthly_last' },
    { kind: 'yearly' },
  ];
  return candidates.find(same) ?? { kind: 'custom' };
}

// ── What comes next ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The next occurrence of a task series after the one at `afterKey` was completed (F4.3 edge cases): by the rule, the
 * first one after it that is not before `today` and not skipped, so a daily task completed three days late is due today,
 * not three times over. For a rule «من آخر مرة» (`X-DAWWEN-FROM=COMPLETION`), the completion day moved by the interval.
 * Null when the series has ended.
 */
export function nextOccurrenceAfter(
  series: RecurrenceSeries,
  afterKey: string,
  context: {
    zone: string;
    /** The owner's day of the completion (D-037), in `zone`. */
    today: LocalDate;
    overrides?: readonly OccurrenceOverride[];
  } & OccurrenceOptions,
): Occurrence | null {
  const rule = parseRRule(series.rrule);
  const { zone, today } = context;
  if (rule.from === 'completion') {
    const date = advance(today, rule);
    const [first] = occurrencesFrom(
      { ...series, start: date },
      startOfDay(date, zone),
      zone,
      context,
    );
    return first ?? null;
  }
  const skipped = new Set(
    (context.overrides ?? [])
      .filter((override) => override.deleted_at === null && override.cancelled)
      .map((override) => normalKey(override.original_start)),
  );
  const after = new Date(afterKey).getTime();
  // A day early: a prayer anchor can put today's occurrence on yesterday evening.
  const from = Math.max(after + 1, startOfDay(today, zone).getTime() - 86_400_000);
  for (const occurrence of occurrencesFrom(series, new Date(from), zone, context)) {
    const key = occurrenceKey(occurrence);
    if (new Date(key).getTime() <= after || compareDates(occurrence.date, today) < 0) continue;
    if (!skipped.has(key)) return occurrence;
  }
  return null;
}

function advance(date: LocalDate, rule: RecurrenceRule): LocalDate {
  switch (rule.freq) {
    case 'daily':
      return addDays(date, rule.interval);
    case 'weekly':
      return addDays(date, rule.interval * 7);
    case 'monthly':
      return addMonths(date, rule.interval);
    case 'yearly':
      return addMonths(date, rule.interval * 12);
  }
}

// ── «دي والجاية» ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Splits a rule at the occurrence on `at` for an edit of «this and following» (F4.3 Behavior 3): the old series ends the
 * day before (`UNTIL`, a day in the owner's zone), and the new one starts on `at` with the rest of a COUNT. `before` is
 * null when no occurrence comes before `at`: the edit then changes the whole series.
 */
export function splitRule(
  series: RecurrenceSeries,
  at: LocalDate,
): { before: string | null; after: string } {
  const rule = parseRRule(series.rrule);
  if (compareDates(at, series.start) <= 0) return { before: null, after: series.rrule };
  let earlier = 0;
  for (const date of recurrenceDays(rule, series.start)) {
    if (compareDates(date, at) >= 0) break;
    earlier += 1;
  }
  if (earlier === 0) return { before: null, after: series.rrule };
  if (rule.count !== null) {
    const rest = rule.count - earlier;
    if (rest < 1) throw new RangeError('The series has ended before the split');
    return {
      before: formatRRule({ ...rule, count: earlier }),
      after: formatRRule({ ...rule, count: rest }),
    };
  }
  return {
    before: formatRRule({ ...rule, until: { date: addDays(at, -1) } }),
    after: series.rrule,
  };
}
