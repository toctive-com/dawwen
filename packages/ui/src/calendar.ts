// SPDX-License-Identifier: AGPL-3.0-only
// The days of a month view. Days are calendar days without a zone, so the arithmetic runs in UTC, where no day is
// longer than another.
import type { Day } from '@dawwen/i18n';

/** 0 is Sunday and 6 Saturday, as `time_prefs.week_start` and `work_days` store them. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** The default first day of the week for every language (D-036, not taken from CLDR). */
export const DEFAULT_WEEK_START: Weekday = 6;

/** A month view always has six weeks, so its height does not change from month to month. */
export const WEEKS_IN_VIEW = 6;

const DAY_MS = 86_400_000;

function timeOf(day: Day): number {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) {
    throw new RangeError('Not a day of the form 2026-12-19');
  }
  return time;
}

const dayAt = (time: number) => new Date(time).toISOString().slice(0, 10) as Day;

export const addDays = (day: Day, count: number): Day => dayAt(timeOf(day) + count * DAY_MS);

export const weekdayOf = (day: Day): Weekday => new Date(timeOf(day)).getUTCDay() as Weekday;

/** The first day of the month of `day`. */
export const firstOfMonth = (day: Day): Day => `${day.slice(0, 8)}01` as Day;

/** The same day of another month, or its last day when that month is shorter (31 January + 1 → 28 February). */
export function addMonths(day: Day, count: number): Day {
  const date = new Date(timeOf(day));
  const target = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1);
  const length = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count + 1, 0));
  const last = length.getUTCDate();
  return addDays(dayAt(target), Math.min(date.getUTCDate(), last) - 1);
}

export const isSameMonth = (a: Day, b: Day): boolean => a.slice(0, 7) === b.slice(0, 7);

/** `day` moved into the range. Days compare as text. */
export function clampDay(day: Day, min?: Day, max?: Day): Day {
  if (min !== undefined && day < min) return min;
  if (max !== undefined && day > max) return max;
  return day;
}

/** The first day of the week that holds `day`. */
export const startOfWeek = (day: Day, weekStart: Weekday): Day =>
  addDays(day, -((weekdayOf(day) - weekStart + 7) % 7));

/**
 * Six weeks of seven days around the month of `day`. Days of the months before and after are `undefined`: the grid
 * shows only one month.
 */
export function monthWeeks(day: Day, weekStart: Weekday): (Day | undefined)[][] {
  const first = firstOfMonth(day);
  const start = startOfWeek(first, weekStart);
  return Array.from({ length: WEEKS_IN_VIEW }, (_, week) =>
    Array.from({ length: 7 }, (_, index) => {
      const shown = addDays(start, week * 7 + index);
      return isSameMonth(shown, first) ? shown : undefined;
    }),
  );
}
