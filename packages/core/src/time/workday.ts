// SPDX-License-Identifier: AGPL-3.0-only
// The workdays of a postpone (F4.5 Behavior 2, F5.3 Behavior 3, T5.3-01): a day is a workday when its weekday is in
// `effectiveWorkWeek(...).work_days` (D-097: all seven by default, so nothing is skipped until the owner sets days off)
// and the days-off resolver does not mark it. The resolver is `core/calendar/daysOff.ts` of T7.2-02 (D-041, confirmed
// holidays); until it exists, callers pass none.
import type { ResolveContext } from './context.js';
import { userDay } from './relative.js';
import { addDays, type LocalDate, weekdayOf } from './zone.js';

/** True for a day the owner does not work although its weekday is a workday: a confirmed holiday (D-041). */
export type DayOff = (date: LocalDate) => boolean;

/** Every day of a year off would be a broken resolver, not a calendar: the search stops there. */
const SEARCH_DAYS = 366;

/** True when `date` is a workday of the week and no day off. */
export function isWorkday(
  date: LocalDate,
  week: { readonly work_days: readonly number[] },
  dayOff?: DayOff,
): boolean {
  return week.work_days.includes(weekdayOf(date)) && !dayOff?.(date);
}

/**
 * The first workday after `date` (never `date` itself): on a Thursday it is Friday under the D-097 default, and Sunday
 * when the owner marked Friday and Saturday off. A week without workdays, which the settings refuse, or a resolver
 * that marks a whole year off, gives the next day.
 */
export function nextWorkday(
  date: LocalDate,
  week: { readonly work_days: readonly number[] },
  dayOff?: DayOff,
): LocalDate {
  for (let days = 1; days <= SEARCH_DAYS; days += 1) {
    const candidate = addDays(date, days);
    if (isWorkday(candidate, week, dayOff)) return candidate;
  }
  return addDays(date, 1);
}

/**
 * The day a short swipe, `z` or «بكرة» of close-the-day postpones to: the next workday after the user-day (D-037), so
 * at 01:00 on Friday under `day_rollover='fajr'` today is still Thursday (F4.5-AC8). The device resolves it, and the
 * command gets the date: the server applies what the owner saw in the toast, also when it runs a day later.
 */
export function postponeTarget(ctx: ResolveContext, dayOff?: DayOff): LocalDate {
  return nextWorkday(userDay(ctx).date, ctx.work_week, dayOff);
}
