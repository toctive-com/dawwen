// SPDX-License-Identifier: AGPL-3.0-only
// What the calendar view shows and what a move of a block writes (E4 F4.5 Behavior 4, T4.5-09), without React, so it is
// tested on rows alone. The screen turns rows of `items` into entries, the view lays them out, and a drag, a menu or a
// key ends in `movePatch`. Other sources (imported events of F4.6, `plan_entries` slots of F5.1) are lists of the same
// `CalendarEntry`, handed to the screen next to the items: nothing here knows where an entry comes from.
import {
  addDays as addLocalDays,
  dayBounds,
  fromLocal,
  isoDate,
  type LocalDate,
  localDateOf,
  parseIsoDate,
  toLocal,
} from '@dawwen/core/zone';
import type { Day } from '@dawwen/i18n';
import { addDays, addMonths, monthWeeks, startOfWeek, type Weekday, weekdayOf } from '@dawwen/ui';

/** The four views of Behavior 4; `?calendar=` of the route keeps the chosen one. */
export const CALENDAR_VIEWS = ['day', 'three_days', 'week', 'month'] as const;
export type CalendarViewKind = (typeof CALENDAR_VIEWS)[number];

export const isCalendarView = (value: unknown): value is CalendarViewKind =>
  typeof value === 'string' && (CALENDAR_VIEWS as readonly string[]).includes(value);

/** The default view: a week, which every width shows (a phone scrolls it). */
export const DEFAULT_CALENDAR_VIEW: CalendarViewKind = 'week';

/**
 * What an entry is. `event`: a Dawwen event; `task`: a task or follow-up on its `scheduled_for` day; `deadline`: a due
 * of an item; `external`: an event of another calendar (F4.6), or any other source that the screen is handed.
 */
export type EntryKind = 'event' | 'task' | 'deadline' | 'external';

/** How a block may move: not at all, to another day (a task), or in days and minutes, and longer or shorter (an event). */
export type Movability = 'none' | 'day' | 'time';

/** The date columns of the item as they were read, so that a move can say what it changes and undo it. */
export interface EntryDates {
  scheduled_for: string | null;
  start_at: string | null;
  end_at: string | null;
}

export interface CalendarEntry {
  /** Unique in the view: an item can be both a scheduled task and a deadline, and a series has many occurrences. */
  key: string;
  /** The item to open and to move; none for an entry of another source. */
  itemId?: string;
  kind: EntryKind;
  title: string;
  workspaceId?: string;
  /** A closed task: shown faded. */
  isDone?: boolean;
  /** Timed: the instants it covers; a deadline at an exact time has `end` = `start`. */
  start?: Date;
  end?: Date;
  /** All-day: its first and last day, both included. */
  day?: Day;
  lastDay?: Day;
  /** A due of a week or a month: "آخر الأسبوع" / "آخر الشهر" in the all-day lane (Edge cases). */
  dueLabel?: 'week_end' | 'month_end';
  movable: Movability;
  dates?: EntryDates;
}

/** The columns of `items` that the calendar reads. Booleans come from SQLite as 0 and 1. */
export interface CalendarItemRow {
  id: string;
  workspace_id: string;
  type: string;
  title: string;
  status: string | null;
  due_at: string | null;
  due_date: string | null;
  due_precision: string | null;
  start_at: string | null;
  end_at: string | null;
  all_day: number | boolean | null;
  rrule: string | null;
  scheduled_for: string | null;
}

/**
 * The live items that may show between two days. Parameters: the workspace (or null for every workspace, twice), the
 * first and last day (for `scheduled_for` and `due_date`), and the first and the end instant as ISO text (for `due_at`,
 * and for events that overlap). A recurring event is read whatever its first day, and expanded here.
 */
export const CALENDAR_ITEMS_QUERY =
  'SELECT id, workspace_id, type, title, status, due_at, due_date, due_precision, start_at, end_at, all_day, rrule, ' +
  'scheduled_for FROM items WHERE deleted_at IS NULL AND (? IS NULL OR workspace_id = ?) AND (' +
  '(scheduled_for >= ? AND scheduled_for <= ?) OR (due_date >= ? AND due_date <= ?) OR ' +
  '(due_at >= ? AND due_at < ?) OR (start_at < ? AND coalesce(end_at, start_at) >= ?) OR ' +
  "(type = 'event' AND rrule IS NOT NULL)) ORDER BY start_at, due_at, title, id";

/** The parameters of `CALENDAR_ITEMS_QUERY` for the days of a view. */
export function calendarQueryParams(
  workspaceId: string | null,
  range: { first: Day; last: Day },
  zone: string,
): (string | null)[] {
  const from = dayBounds(localOf(range.first), zone).start.toISOString();
  const to = dayBounds(localOf(range.last), zone).end.toISOString();
  return [
    workspaceId,
    workspaceId,
    range.first,
    range.last,
    range.first,
    range.last,
    from,
    to,
    to,
    from,
  ];
}

// ── Days ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const localOf = (day: Day): LocalDate => {
  const local = parseIsoDate(day);
  if (!local) throw new RangeError(`Not a day: ${day}`);
  return local;
};

const dayOf = (local: LocalDate) => isoDate(local) as Day;

/** The calendar day that a clock in `zone` shows at `instant`. */
export const dayIn = (instant: Date, zone: string): Day => dayOf(localDateOf(instant, zone));

/**
 * The days a view shows around `anchor`, in the order of the week: the first at the start side (on the right in
 * Arabic, docs/spikes/calendar.md rule 1). A month gives its six weeks, with the days of the months around it too, so a
 * week row is always full; `isSameMonth` greys them.
 */
export function daysOfView(view: CalendarViewKind, anchor: Day, weekStart: Weekday): Day[] {
  switch (view) {
    case 'day':
      return [anchor];
    case 'three_days':
      return [anchor, addDays(anchor, 1), addDays(anchor, 2)];
    case 'week': {
      const first = startOfWeek(anchor, weekStart);
      return Array.from({ length: 7 }, (_, index) => addDays(first, index));
    }
    case 'month': {
      const weeks = monthWeeks(anchor, weekStart);
      const first = weeks[0]?.find((day) => day !== undefined) ?? anchor;
      const start = startOfWeek(first, weekStart);
      return Array.from({ length: weeks.length * 7 }, (_, index) => addDays(start, index));
    }
  }
}

/** The anchor of the next (`step` = 1) or the previous (-1) page of a view. */
export function stepAnchor(view: CalendarViewKind, anchor: Day, step: 1 | -1): Day {
  switch (view) {
    case 'day':
      return addDays(anchor, step);
    case 'three_days':
      return addDays(anchor, 3 * step);
    case 'week':
      return addDays(anchor, 7 * step);
    case 'month':
      return addMonths(anchor, step);
  }
}

/** Whether a day is off: not one of `time_prefs.work_days` (days off are derived, D-097). */
export const isDayOff = (day: Day, workDays: readonly number[]): boolean =>
  !workDays.includes(weekdayOf(day));

// ── Entries from items ───────────────────────────────────────────────────────────────────────────────────────────────

/** How many occurrences of one series a view may show: a month of a daily series, with room. */
const MAX_OCCURRENCES = 62;

const isTrue = (value: number | boolean | null) => value === true || value === 1;

const instantOf = (text: string | null): Date | undefined => {
  if (text === null) return undefined;
  const instant = new Date(text);
  return Number.isNaN(instant.getTime()) ? undefined : instant;
};

const isDay = (text: string | null): text is Day => text !== null && parseIsoDate(text) !== null;

/** The last day an all-day span covers: its end is the first instant after it, as iCalendar has it. */
const lastDayOf = (start: Date, end: Date | undefined, zone: string): Day =>
  end && end.getTime() > start.getTime()
    ? dayIn(new Date(end.getTime() - 1), zone)
    : dayIn(start, zone);

const overlaps = (entry: CalendarEntry, first: Day, last: Day): boolean =>
  entry.day !== undefined
    ? entry.day <= last && (entry.lastDay ?? entry.day) >= first
    : entry.start !== undefined;

/**
 * Occurrences of a recurring event whose start falls in the range, as instants: the same clock time in `zone` on every
 * day of the rule (F4.3), so summer time does not move it. A rule that does not parse shows its first occurrence only.
 */
function occurrencesOf(
  row: CalendarItemRow,
  start: Date,
  range: { from: Date; to: Date },
  zone: string,
  expand: Expand,
): Date[] {
  try {
    const wall = toLocal(start, zone);
    const duration = (instantOf(row.end_at)?.getTime() ?? start.getTime()) - start.getTime();
    // A long event that started before the range still covers its first day.
    const from = new Date(range.from.getTime() - Math.max(duration, 0));
    return expand(
      {
        rrule: row.rrule ?? '',
        start: { year: wall.year, month: wall.month, day: wall.day },
        time: { kind: 'clock', hour: wall.hour, minute: wall.minute },
      },
      from,
      zone,
    ).filter((at) => at.getTime() < range.to.getTime());
  } catch {
    return [start];
  }
}

/** `nextOccurrences` of `@dawwen/core`, handed in: the narrow entries of core do not carry the rules. */
export type Expand = (
  series: {
    rrule: string;
    start: LocalDate;
    time: { kind: 'clock'; hour: number; minute: number };
  },
  from: Date,
  zone: string,
) => Date[];

/** `nextOccurrences` of core as an `Expand`, for the screen. */
export const expandWith =
  (
    next: (
      series: Parameters<Expand>[0],
      from: Date,
      zone: string,
      n: number,
    ) => readonly { at: Date | null }[],
  ): Expand =>
  (series, from, zone) =>
    next(series, from, zone, MAX_OCCURRENCES).flatMap(({ at }) => (at ? [at] : []));

/**
 * The entries of the rows between two days, in `zone`. An event covers its instants (all-day ones the lane); a task or
 * follow-up with `scheduled_for` stands in the lane of that day; a due shows as a deadline: at its time when exact, in the
 * lane otherwise ("آخر الأسبوع" for a week). A cancelled task and a fuzzy due have no place.
 */
export function entriesOfItems(
  rows: readonly CalendarItemRow[],
  range: { first: Day; last: Day },
  zone: string,
  expand: Expand,
): CalendarEntry[] {
  const bounds = {
    from: dayBounds(localOf(range.first), zone).start,
    to: dayBounds(localOf(range.last), zone).end,
  };
  const entries: CalendarEntry[] = [];
  for (const row of rows) {
    if (row.status === 'cancelled') continue;
    const base = {
      itemId: row.id,
      title: row.title,
      workspaceId: row.workspace_id,
      ...(row.status === 'done' && { isDone: true }),
      dates: { scheduled_for: row.scheduled_for, start_at: row.start_at, end_at: row.end_at },
    };
    const start = instantOf(row.start_at);
    if (row.type === 'event' && start) {
      const end = instantOf(row.end_at);
      const isRecurring = row.rrule !== null && row.rrule !== '';
      const starts = isRecurring ? occurrencesOf(row, start, bounds, zone, expand) : [start];
      const length = end ? end.getTime() - start.getTime() : 0;
      for (const at of starts) {
        const until = new Date(at.getTime() + length);
        const key = isRecurring ? `event:${row.id}@${at.toISOString()}` : `event:${row.id}`;
        // An occurrence of a series moves with its own override (F4.3), which this view does not write yet.
        const movable: Movability = isRecurring ? 'none' : isTrue(row.all_day) ? 'day' : 'time';
        entries.push(
          isTrue(row.all_day)
            ? {
                ...base,
                key,
                kind: 'event',
                day: dayIn(at, zone),
                lastDay: lastDayOf(at, end && until, zone),
                movable,
              }
            : { ...base, key, kind: 'event', start: at, end: until, movable },
        );
      }
      continue;
    }
    if ((row.type === 'task' || row.type === 'follow_up') && isDay(row.scheduled_for)) {
      entries.push({
        ...base,
        key: `task:${row.id}`,
        kind: 'task',
        day: row.scheduled_for,
        movable: 'day',
      });
    }
    const due = deadlineOf(row, zone);
    if (due)
      entries.push({ ...base, key: `due:${row.id}`, kind: 'deadline', movable: 'none', ...due });
  }
  return entries.filter((entry) => overlaps(entry, range.first, range.last));
}

function deadlineOf(
  row: CalendarItemRow,
  zone: string,
): Pick<CalendarEntry, 'start' | 'end' | 'day' | 'dueLabel'> | undefined {
  const dueAt = instantOf(row.due_at);
  switch (row.due_precision) {
    case 'exact':
      return dueAt ? { start: dueAt, end: dueAt } : undefined;
    case 'day':
    case 'week':
    case 'month': {
      const day = isDay(row.due_date) ? row.due_date : dueAt ? dayIn(dueAt, zone) : undefined;
      if (!day) return undefined;
      return {
        day,
        ...(row.due_precision === 'week' && { dueLabel: 'week_end' as const }),
        ...(row.due_precision === 'month' && { dueLabel: 'month_end' as const }),
      };
    }
    case 'fuzzy':
    case null:
      return undefined;
    default:
      // A precision from a newer server that this build does not know.
      return undefined;
  }
}

// ── Per day ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const DAY_MINUTES = 24 * 60;

/** A part of a timed entry inside one day, in minutes of that day's wall clock. */
export interface DaySegment {
  entry: CalendarEntry;
  start: number;
  end: number;
  /** The entry began the day before, or goes on after this day. */
  isContinued: boolean;
  /** Side by side with overlapping segments: its lane and how many lanes its group has. */
  lane: number;
  lanes: number;
}

const wallMinutes = (instant: Date, zone: string) => {
  const { hour, minute } = toLocal(instant, zone);
  return hour * 60 + minute;
};

/**
 * The timed entries of `day`, cut at its bounds in `zone` and placed side by side where they overlap. An event over
 * midnight shows in both days; on the day the clocks change, a block stands at the wall-clock times it shows (Edge cases:
 * "rendered by instants converted per day in the user zone").
 */
export function segmentsOfDay(
  entries: readonly CalendarEntry[],
  day: Day,
  zone: string,
): DaySegment[] {
  const { start: dayStart, end: dayEnd } = dayBounds(localOf(day), zone);
  const found: Omit<DaySegment, 'lane' | 'lanes'>[] = [];
  for (const entry of entries) {
    if (!entry.start) continue;
    const end = entry.end ?? entry.start;
    const isPoint = end.getTime() === entry.start.getTime();
    const inside = isPoint
      ? entry.start >= dayStart && entry.start < dayEnd
      : entry.start < dayEnd && end > dayStart;
    if (!inside) continue;
    const startsBefore = entry.start < dayStart;
    const endsAfter = end > dayEnd || (!isPoint && end.getTime() === dayEnd.getTime());
    const from = startsBefore ? 0 : wallMinutes(entry.start, zone);
    const to = endsAfter ? DAY_MINUTES : wallMinutes(end, zone);
    found.push({
      entry,
      start: from,
      // The hour that the clocks repeat can put a wall-clock end before the start.
      end: Math.max(to, from),
      isContinued: startsBefore || (endsAfter && end > dayEnd),
    });
  }
  return layOutLanes(found);
}

/** Overlapping segments side by side: each group that overlaps shares the width of the column in lanes. */
function layOutLanes(segments: Omit<DaySegment, 'lane' | 'lanes'>[]): DaySegment[] {
  const sorted = [...segments].sort(
    (a, b) => a.start - b.start || b.end - a.end || a.entry.key.localeCompare(b.entry.key),
  );
  const placed: DaySegment[] = [];
  let group: DaySegment[] = [];
  let groupEnd = -1;
  const closeGroup = () => {
    const lanes = Math.max(1, ...group.map((segment) => segment.lane + 1));
    for (const segment of group) segment.lanes = lanes;
    group = [];
  };
  for (const segment of sorted) {
    // A point (a deadline) still takes a little room, as its block has a height.
    const end = Math.max(segment.end, segment.start + 15);
    if (segment.start >= groupEnd) closeGroup();
    const taken = new Set(
      group
        .filter((other) => Math.max(other.end, other.start + 15) > segment.start)
        .map((o) => o.lane),
    );
    let lane = 0;
    while (taken.has(lane)) lane += 1;
    const one: DaySegment = { ...segment, lane, lanes: 1 };
    group.push(one);
    placed.push(one);
    groupEnd = Math.max(groupEnd, end);
  }
  closeGroup();
  return placed;
}

/** The all-day entries on `day`: spans that cover it, tasks of the day, and dues without a time. */
export const allDayOf = (entries: readonly CalendarEntry[], day: Day): CalendarEntry[] =>
  entries.filter(
    (entry) => entry.day !== undefined && entry.day <= day && (entry.lastDay ?? entry.day) >= day,
  );

/** Every entry of `day`, all-day first then by time: the month cell and the day's screen-reader summary. */
export function entriesOfDay(
  entries: readonly CalendarEntry[],
  day: Day,
  zone: string,
): CalendarEntry[] {
  return [
    ...allDayOf(entries, day),
    ...segmentsOfDay(entries, day, zone)
      .sort((a, b) => a.start - b.start || a.entry.key.localeCompare(b.entry.key))
      .map((segment) => segment.entry),
  ];
}

/** How many entries a month cell lists before "+N" (Behavior 4, performance: a cell never grows with the data). */
export const MONTH_CELL_LIMIT = 3;

/** The entries a month cell shows, and how many more it hides behind "+N". */
export function monthCell(
  dayEntries: readonly CalendarEntry[],
  limit = MONTH_CELL_LIMIT,
): { shown: CalendarEntry[]; more: number } {
  // With one too many, "+1" would take the room of the entry it hides.
  if (dayEntries.length <= limit) return { shown: [...dayEntries], more: 0 };
  return { shown: dayEntries.slice(0, limit - 1), more: dayEntries.length - (limit - 1) };
}

// ── Moves ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The smallest step of a time move and the shortest event a resize leaves (docs/spikes/calendar.md). */
export const MINUTE_STEP = 15;

export interface Move {
  /** Days later (negative: earlier). */
  days: number;
  /** Minutes later for the start of a timed event (and its end, unless `resize`). */
  minutes: number;
  /** Change only the end of a timed event by `minutes`. */
  isResize?: boolean;
}

/** The patch of `items.setDates` for a move, and the patch that undoes it. Nothing for a move that changes nothing. */
export interface MovePatch {
  itemId: string;
  patch: Partial<EntryDates>;
  undo: Partial<EntryDates>;
  /** The day the entry lands on, for the toast. */
  day: Day;
}

/** The same wall-clock time `days` and `minutes` later in `zone`; a time the clocks skip moves past the gap. */
function shifted(instant: Date, days: number, minutes: number, zone: string): Date {
  const wall = toLocal(instant, zone);
  const total = wall.hour * 60 + wall.minute + minutes;
  const dayShift = days + Math.floor(total / DAY_MINUTES);
  const inDay = ((total % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const date = addLocalDays(wall, dayShift);
  const moved = fromLocal(
    { ...date, hour: Math.floor(inDay / 60), minute: inDay % 60 },
    zone,
  ).instant;
  // Zones are whole minutes off UTC: the seconds stay.
  return new Date(moved.getTime() + (instant.getTime() % 60_000));
}

/**
 * What a drag, a menu entry or a key writes (Behavior 4 "Drag/resize: event → `start_at`/`end_at`; task →
 * `scheduled_for`"). A task moves by whole days; a timed event by days and minutes, or its end alone (resize, never
 * shorter than `MINUTE_STEP`); an all-day event by days.
 */
export function movePatch(entry: CalendarEntry, move: Move, zone: string): MovePatch | undefined {
  if (entry.movable === 'none' || !entry.itemId || !entry.dates) return undefined;
  const { dates } = entry;
  if (entry.kind === 'task') {
    if (move.days === 0 || move.isResize || !entry.day) return undefined;
    const day = addDays(entry.day, move.days);
    return {
      itemId: entry.itemId,
      patch: { scheduled_for: day },
      undo: { scheduled_for: dates.scheduled_for },
      day,
    };
  }
  const start = instantOf(dates.start_at);
  if (!start) return undefined;
  const end = instantOf(dates.end_at);
  const undo = { start_at: dates.start_at, end_at: dates.end_at };
  if (move.isResize) {
    if (entry.movable !== 'time' || move.minutes === 0) return undefined;
    const from = end ?? start;
    let until = shifted(from, 0, move.minutes, zone);
    const shortest = start.getTime() + MINUTE_STEP * 60_000;
    if (until.getTime() < shortest) until = new Date(shortest);
    if (until.getTime() === from.getTime()) return undefined;
    return {
      itemId: entry.itemId,
      patch: { end_at: until.toISOString() },
      undo: { end_at: dates.end_at },
      day: dayIn(start, zone),
    };
  }
  const minutes = entry.movable === 'time' ? move.minutes : 0;
  if (move.days === 0 && minutes === 0) return undefined;
  const newStart = shifted(start, move.days, minutes, zone);
  return {
    itemId: entry.itemId,
    patch: {
      start_at: newStart.toISOString(),
      ...(end && { end_at: shifted(end, move.days, minutes, zone).toISOString() }),
    },
    undo,
    day: dayIn(newStart, zone),
  };
}

/** The days between two days: how far "Move to…" a day of the view is. */
export const daysFromTo = (from: Day, to: Day): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The day an entry counts from for "Move to…": its own day, or the day of its start. */
export const entryDay = (entry: CalendarEntry, zone: string): Day | undefined =>
  entry.day ?? (entry.start ? dayIn(entry.start, zone) : undefined);
