// SPDX-License-Identifier: AGPL-3.0-only
// When a nudge rule runs (E3 F3.7 Behavior 2, 02-architecture §7.2): the next due time of a schedule, in UTC, from the
// user's zone, work days and prayer times. The worker materializes it into `scheduled_runs.next_run_at` and moves it on
// after each run; the API asks it whether a settings change moved the times. Pure: no clock, no database.
import { z } from 'zod';
import { readLocation, readReligiousPrefs, type PrefsRow } from '../planning/prefs.js';
import { readSettings } from '../settings/groups.js';
import { CAIRO, type PrayerLocation, type PrayerMethod, prayerTimes } from '../time/prayer.js';
import {
  addDays,
  DEFAULT_ZONE,
  fromLocal,
  isZone,
  type LocalDate,
  localDateOf,
  weekdayOf,
} from '../time/zone.js';

/** `HH:MM`, 00:00–23:59. */
const WALL_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const weekdaysSchema = z
  .array(z.int().min(0).max(6))
  .max(7)
  .refine((days) => new Set(days).size === days.length);

/**
 * The days a schedule runs on: every day (absent), the user's `time_prefs.work_days` (D-097: a day the owner removes
 * drops the run), or fixed weekdays (0 is Sunday), such as `brief_days`. An empty list runs on no day.
 */
const daysSchema = z.union([z.literal('work_days'), weekdaysSchema]).optional();

/**
 * When a trigger is evaluated for a user. `interval`: every `minutes`, on a grid from the epoch, so every user's runs
 * fall on the same minutes (60 → on the hour). `daily`: once a day at a wall-clock time in the user's zone.
 */
export const nudgeScheduleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('interval'), minutes: z.int().min(1).max(1440), days: daysSchema }),
  z.object({ kind: z.literal('daily'), at: z.string().regex(WALL_TIME), days: daysSchema }),
]);
export type NudgeSchedule = z.infer<typeof nudgeScheduleSchema>;

/**
 * The prayer holds of a user: while one lasts no nudge run is due, and a run that falls inside moves to its end (F3.7
 * Behavior 3: no nudge in the `prayer_quiet_min` after each adhan, nor in the Jumu'ah block on Friday). Only with
 * `religious_features_enabled` and the feature's own flag (D-038); with the switch off there are none and no prayer
 * time is computed. Ramadan's iftar and taraweeh holds depend on the date's Ramadan state and stay with the policy
 * (T3.7-03), which defers any nudge that still lands in one.
 */
export interface NudgeHolds {
  location: PrayerLocation;
  method: PrayerMethod;
  /** Minutes after each of the five adhans; null: `prayer_anchors` is off. */
  quiet_min: number | null;
  /** Dhuhr − 30 → Dhuhr + this on Fridays; null: `jumuah_block` is off. */
  jumuah_min: number | null;
}

/** What the times of a user's nudge runs depend on. Equal clocks give equal times. */
export interface NudgeClock {
  /** IANA zone; `Africa/Cairo` without a valid one. */
  zone: string;
  /** `time_prefs.work_days`, in the order of the week. */
  work_days: number[];
  holds: NudgeHolds | null;
}

/** Before Dhuhr on Friday the Jumu'ah block starts (F3.7 Behavior 3). */
const JUMUAH_LEAD_MIN = 30;
const FRIDAY = 5;
const FIVE = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
const MINUTE = 60_000;

/** The columns of `user_settings` the clock reads. */
export type NudgeClockRow = PrefsRow & { timezone?: unknown };

const own = (row: NudgeClockRow | null | undefined, column: keyof NudgeClockRow): unknown =>
  row !== null && typeof row === 'object' && Object.hasOwn(row, column) ? row[column] : undefined;

/** The clock of a `user_settings` row. No row, or a wrong value in it, gives the defaults (Cairo, every day). */
export function nudgeClockOf(row: NudgeClockRow | null | undefined): NudgeClock {
  const zone = own(row, 'timezone');
  const time = readSettings('time_prefs', own(row, 'time_prefs'));
  const religious = readReligiousPrefs(row);
  const quiet = religious.features.prayer_anchors ? religious.prayer_quiet_min : null;
  const jumuah = religious.features.jumuah_block ? religious.jumuah_block_min : null;
  const centroid = readLocation(row).centroid;
  return {
    zone: typeof zone === 'string' && isZone(zone) ? zone : DEFAULT_ZONE,
    work_days: [...time.work_days].sort((a, b) => a - b),
    holds:
      (quiet ?? 0) > 0 || jumuah !== null
        ? {
            // The city's centroid, or Cairo while the user has none (F3.7 "Edge cases", D-042).
            location: centroid ? { latitude: centroid.lat, longitude: centroid.lng } : { ...CAIRO },
            method: time.prayer_method,
            quiet_min: quiet && quiet > 0 ? quiet : null,
            jumuah_min: jumuah,
          }
        : null,
  };
}

/**
 * Whether a change of `user_settings` can move the times of nudge runs: a new row, or one whose clock differs. `before`
 * and `after` are the columns of one change (a command's `Change`), so a column missing from both is unchanged.
 */
export function nudgeClockMoved(before: NudgeClockRow | null, after: NudgeClockRow): boolean {
  if (before === null) return true;
  // Column by column, each on its own: the clock of a partial row would read a missing master switch as off and miss
  // a change of the prayer minutes made while it is on.
  return (Object.keys(CLOCK_PARTS) as (keyof typeof CLOCK_PARTS)[]).some(
    (column) =>
      Object.hasOwn(after, column) &&
      JSON.stringify(CLOCK_PARTS[column](own(before, column))) !==
        JSON.stringify(CLOCK_PARTS[column](own(after, column))),
  );
}

const same = (value: unknown) => value ?? null;

/** The part of each column that the clock reads. */
const CLOCK_PARTS = {
  timezone: same,
  location_lat: same,
  location_lng: same,
  religious_features_enabled: same,
  time_prefs: (value: unknown) => {
    const { work_days, prayer_method } = readSettings('time_prefs', value);
    return { work_days: [...work_days].sort((a, b) => a - b), prayer_method };
  },
  religious_prefs: (value: unknown) => {
    const { features, prayer_quiet_min, jumuah_block_min } = readSettings('religious_prefs', value);
    return {
      prayer_anchors: features.prayer_anchors,
      jumuah_block: features.jumuah_block,
      prayer_quiet_min,
      jumuah_block_min,
    };
  },
} satisfies Partial<Record<keyof NudgeClockRow, (value: unknown) => unknown>>;

interface Span {
  start: number;
  end: number;
}

/** The holds of one local day, as instants. A day whose prayer times cannot be computed (polar night) has none. */
function holdsOn(date: LocalDate, holds: NudgeHolds): Span[] {
  let times: ReturnType<typeof prayerTimes>;
  try {
    times = prayerTimes(date, holds.location, holds.method);
  } catch {
    return [];
  }
  const spans: Span[] = [];
  if (holds.quiet_min !== null) {
    for (const prayer of FIVE) {
      const adhan = times[prayer].getTime();
      spans.push({ start: adhan, end: adhan + holds.quiet_min * MINUTE });
    }
  }
  if (holds.jumuah_min !== null && weekdayOf(date) === FRIDAY) {
    const dhuhr = times.dhuhr.getTime();
    spans.push({
      start: dhuhr - JUMUAH_LEAD_MIN * MINUTE,
      end: dhuhr + holds.jumuah_min * MINUTE,
    });
  }
  return spans;
}

/** The local days around an instant whose prayer holds can contain it. */
const HOLD_DAYS = [-2, -1, 0, 1, 2] as const;

/**
 * `instant`, or the end of the hold it falls in, and of the holds that this end falls in again (the Jumu'ah block holds
 * Dhuhr's quiet minutes). A hold is `[start, end)`: a run at its end is due.
 */
export function outOfHolds(instant: Date, clock: NudgeClock): Date {
  const { holds } = clock;
  if (!holds) return instant;
  let at = instant.getTime();
  // Each step moves to a later end; a day has at most six holds, so a few steps always settle.
  for (let step = 0; step < 16; step++) {
    const today = localDateOf(new Date(at), clock.zone);
    // The prayer times are those of the user's city, the days those of the user's zone, and the two can be a day
    // apart (a zone west of the city has the city's next Fajr on its evening; Isha can reach past midnight). Two days
    // each way cover any zone and any city.
    const spans = HOLD_DAYS.flatMap((offset) => holdsOn(addDays(today, offset), holds));
    const inside = spans.filter(({ start, end }) => start <= at && at < end);
    if (inside.length === 0) return new Date(at);
    at = Math.max(...inside.map(({ end }) => end));
  }
  return new Date(at);
}

/** The weekdays a schedule runs on; null: every day. */
function daysOf(schedule: NudgeSchedule, clock: NudgeClock): ReadonlySet<number> | null {
  if (schedule.days === undefined) return null;
  return new Set(schedule.days === 'work_days' ? clock.work_days : schedule.days);
}

/** Enough days to find any weekday, from the day before (a run held past midnight) to a week ahead. */
const DAYS_AHEAD = 9;
/** A bound on the grid points one search visits: a day of one-minute runs and some holds. */
const MAX_GRID_STEPS = 4 * 1440;

/**
 * The first due time of `schedule` strictly after `after`, or null when it runs on no day. The occurrence is taken on
 * its own local day: a day the schedule skips has none. A daily time that the clocks skip in spring moves to the first
 * minute after the gap, one they repeat in autumn runs once, the first time (`fromLocal`). An occurrence inside a
 * prayer hold moves to the end of the hold, where the owner can be reached again.
 */
export function nextNudgeRunAt(
  schedule: NudgeSchedule,
  after: Date,
  clock: NudgeClock,
): Date | null {
  const days = daysOf(schedule, clock);
  if (days?.size === 0) return null;
  const runsOn = (date: LocalDate) => days === null || days.has(weekdayOf(date));

  if (schedule.kind === 'daily') {
    const [hour = 0, minute = 0] = schedule.at.split(':').map(Number);
    const today = localDateOf(after, clock.zone);
    for (let offset = -1; offset <= DAYS_AHEAD; offset++) {
      const day = addDays(today, offset);
      if (!runsOn(day)) continue;
      const due = outOfHolds(fromLocal({ ...day, hour, minute }, clock.zone).instant, clock);
      if (due > after) return due;
    }
    return null;
  }

  const step = schedule.minutes * MINUTE;
  // From the grid point at or before `after`: it is already past, unless a hold it falls in ends after `after`.
  let point = Math.floor(after.getTime() / step) * step;
  for (let visits = 0; visits < MAX_GRID_STEPS; visits++) {
    const day = localDateOf(new Date(point), clock.zone);
    if (!runsOn(day)) {
      // The first grid point of the next day: its local midnight (or the end of a gap that skips it).
      const next = fromLocal({ ...addDays(day, 1), hour: 0, minute: 0 }, clock.zone).instant;
      point = Math.ceil(next.getTime() / step) * step;
      continue;
    }
    const due = outOfHolds(new Date(point), clock);
    if (due > after) return due;
    point += step;
  }
  return null;
}

/**
 * The due time a run taken at `now` fires for, or none when it is too late. After downtime the row may have missed
 * several occurrences: it fires once, for the latest one that has come, when that is within `graceMs` of `now`; so a
 * worker that was down sends no burst of missed nudges (02-architecture §7.2, F3.7 "Edge cases").
 */
export function dueNudgeRun(
  schedule: NudgeSchedule,
  stored: Date,
  now: Date,
  graceMs: number,
  clock: NudgeClock,
): Date | undefined {
  const floor = now.getTime() - graceMs;
  let due = stored.getTime() >= floor && stored <= now ? stored : undefined;
  let next = nextNudgeRunAt(schedule, new Date(Math.max(stored.getTime(), floor - 1)), clock);
  // One step per occurrence within the grace: 120 for an every-minute run with the default grace.
  for (let steps = 0; next && next <= now && steps < MAX_GRID_STEPS; steps++) {
    due = next;
    next = nextNudgeRunAt(schedule, next, clock);
  }
  return due;
}
