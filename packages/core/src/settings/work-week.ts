// SPDX-License-Identifier: AGPL-3.0-only
import type { GroupSettings } from './groups.js';

type TimePrefs = GroupSettings<'time_prefs'>;
export type WorkHours = TimePrefs['work_hours'];

export interface WorkWeek {
  /** 0 is Sunday. In the order of the week. */
  work_days: number[];
  /** Only for the work days. An end before the start is on the next day. */
  work_hours: WorkHours;
  /** The days off. Calculated here and stored nowhere (D-097). */
  weekend_days: number[];
  /** «آخر الأسبوع»: by default Friday (D-098). */
  last_work_day: number;
}

/** The user's work week, or the one of a workspace that has its own days or hours (02-architecture §2.14.2). */
export function effectiveWorkWeek(
  user: Pick<TimePrefs, 'work_days' | 'work_hours' | 'week_start'>,
  workspace?: { work_days: readonly number[] | null; work_hours: WorkHours | null },
): WorkWeek {
  const chosen = workspace?.work_days ?? user.work_days;
  const week = Array.from({ length: 7 }, (_, index) => (user.week_start + index) % 7);
  const work_days = week.filter((day) => chosen.includes(day));
  const spans = workspace?.work_hours ?? user.work_hours;
  const [usual] = user.work_hours;
  // A workspace can be open on a day that the user has no hours for. It then gets the user's first hours.
  const bare = work_days.filter((day) => !spans.some(({ days }) => days.includes(day)));
  const inherits = workspace?.work_days && !workspace.work_hours;
  const extra = inherits && usual && bare.length > 0 ? [{ ...usual, days: bare }] : [];
  const work_hours = [...spans, ...extra]
    .map((span) => ({ ...span, days: span.days.filter((day) => chosen.includes(day)) }))
    .filter(({ days }) => days.length > 0);
  return {
    work_days,
    work_hours,
    weekend_days: week.filter((day) => !chosen.includes(day)),
    // The settings refuse a week without work days.
    last_work_day: work_days.at(-1) ?? (user.week_start + 6) % 7,
  };
}
