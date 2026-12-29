// SPDX-License-Identifier: AGPL-3.0-only
// The arithmetic of a calendar built from our own views (docs/spikes/calendar.md, T4.5-07): days are columns in the
// order of the week, and the layout puts the first at the start side. Nothing here knows left or right, except a
// drag, whose distance the screen measures from left to right.
import type { Day, Direction } from '@dawwen/i18n';
import { addDays, startOfWeek, towardsEnd, type Weekday } from '@dawwen/ui';

const DAY_MS = 86_400_000;

/** Minutes after midnight on the wall clock of the reader, such as 570 for 09:30. */
export type Minutes = number;

export interface Hours {
  /** The first hour that the grid shows. */
  first: number;
  /** The hour where the grid ends: 24 for midnight. */
  last: number;
  /** Points for one hour. */
  height: number;
}

/** The seven days of the week that holds `day`, the first at the start side. */
export const weekOf = (day: Day, weekStart: Weekday): Day[] =>
  Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(day, weekStart), index));

/** Where a block from `start` to `end` stands in its day column. Parts outside the hours are cut off. */
export function slotBox(
  start: Minutes,
  end: Minutes,
  hours: Hours,
): { top: number; height: number } {
  const clamp = (minutes: Minutes) =>
    Math.min(Math.max(minutes, hours.first * 60), hours.last * 60);
  const top = ((clamp(start) - hours.first * 60) / 60) * hours.height;
  // A short block stays big enough to touch, as an event of five minutes would be a line.
  const height = Math.max(((clamp(end) - clamp(start)) / 60) * hours.height, hours.height / 2);
  return { top, height };
}

/**
 * Days that a block moved when it was let go `dx` points to the right of where it was taken. In Arabic the days run
 * from right to left, so moving to the right is going back in time.
 */
export function daysMoved(dx: number, columnWidth: number, direction: Direction): number {
  if (columnWidth <= 0) return 0;
  // `+ 0` turns -0 into 0.
  return Math.round((dx * towardsEnd(direction)) / columnWidth) + 0;
}

/** Minutes that a block moved down when let go `dy` points lower, in steps of `step`. */
export function minutesMoved(dy: number, hourHeight: number, step = 15): Minutes {
  if (hourHeight <= 0) return 0;
  return Math.round((dy / hourHeight) * (60 / step)) * step + 0;
}

const daysBetween = (from: Day, to: Day) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * A bar of a timeline from `start` to `end` (both included) on an axis of `days` days from `from`, as shares of the
 * axis from its start side. `undefined` when the bar is outside the axis.
 */
export function barSpan(
  start: Day,
  end: Day,
  from: Day,
  days: number,
): { start: `${number}%`; width: `${number}%` } | undefined {
  const first = Math.max(daysBetween(from, start), 0);
  const last = Math.min(daysBetween(from, end), days - 1);
  if (last < first) return undefined;
  const share = (count: number) => `${Math.round((count / days) * 10_000) / 100}%` as const;
  return { start: share(first), width: share(last - first + 1) };
}
