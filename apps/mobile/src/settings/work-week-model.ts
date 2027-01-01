// SPDX-License-Identifier: AGPL-3.0-only
// The work week as the shared control edits it (F2.4, T2.4-10; D-097): one line per weekday, in the order of the user's
// week, each a workday or not and with its own hours. Stored it is `work_days` plus `work_hours`, a list of spans whose
// days share the same hours: `time_prefs` for the user, `workspaces.work_days`/`work_hours` for a workspace override.
// No React here, so the tests read it directly.
import {
  type GroupSettings,
  someDaysSchema,
  weeklySpansSchema,
} from '@dawwen/core/settings/groups';

type WorkHours = GroupSettings<'time_prefs'>['work_hours'];

export interface WorkWeekValue {
  /** 0 is Sunday. Never empty: the settings refuse a week without a workday. */
  work_days: number[];
  work_hours: WorkHours;
}

export interface DayHours {
  /** 0 is Sunday. */
  day: number;
  works: boolean;
  /** `HH:MM` in the user's zone. An end before the start is after midnight. */
  start: string;
  end: string;
}

/** The hours of a fresh tenant (D-097), for a day that has none. */
export const DEFAULT_HOURS = { start: '09:00', end: '21:00' } as const;

/** The seven days in the order of the user's week (`time_prefs.week_start`, Saturday by default, D-036). */
export const weekDays = (weekStart: number): number[] =>
  Array.from({ length: 7 }, (_, index) => (weekStart + index) % 7);

/**
 * One line per day of the week. A day without a span of its own (a day off, or a workday the spans forget) takes the
 * first span's hours, so turning it into a workday gives it the usual hours.
 */
export function dayHoursOf(value: WorkWeekValue, weekStart: number): DayHours[] {
  const [usual] = value.work_hours;
  return weekDays(weekStart).map((day) => {
    const span = value.work_hours.find(({ days }) => days.includes(day)) ?? usual;
    return {
      day,
      works: value.work_days.includes(day),
      start: span?.start ?? DEFAULT_HOURS.start,
      end: span?.end ?? DEFAULT_HOURS.end,
    };
  });
}

/**
 * The stored form of the lines: the workdays, and one span per distinct pair of hours in the order of the week. Hours of
 * a day off are not kept (they would have no effect, 02 §2.14.2). Undefined when no day is a workday.
 */
export function workWeekOf(lines: readonly DayHours[]): WorkWeekValue | undefined {
  const working = lines.filter(({ works }) => works);
  if (working.length === 0) return undefined;
  const spans = new Map<string, WorkHours[number]>();
  for (const { day, start, end } of working) {
    const key = `${start}-${end}`;
    const span = spans.get(key);
    if (span) span.days.push(day);
    else spans.set(key, { days: [day], start, end });
  }
  const ascending = (days: number[]) => [...days].sort((a, b) => a - b);
  return {
    work_days: ascending(working.map(({ day }) => day)),
    work_hours: [...spans.values()].map((span) => ({ ...span, days: ascending(span.days) })),
  };
}

/** Whether two values say the same week, however their spans are cut or ordered. */
export function sameWorkWeek(a: WorkWeekValue, b: WorkWeekValue, weekStart: number): boolean {
  const canonical = (value: WorkWeekValue) =>
    JSON.stringify(workWeekOf(dayHoursOf(value, weekStart)));
  return canonical(a) === canonical(b);
}

export type WorkWeekProblem = 'no_workday' | 'same_time';

/** Why the lines cannot be saved: no workday left, or a workday that starts when it ends. */
export function workWeekProblem(lines: readonly DayHours[]): WorkWeekProblem | undefined {
  const working = lines.filter(({ works }) => works);
  if (working.length === 0) return 'no_workday';
  if (working.some(({ start, end }) => start === end)) return 'same_time';
  return undefined;
}

/** An end before the start: the work ends after midnight, on the next day. */
export const endsNextDay = ({ start, end }: Pick<DayHours, 'start' | 'end'>): boolean =>
  end < start;

/** The days of the lines whose hours are not those of the first workday, for "different hours" marks. */
export function differentDays(lines: readonly DayHours[]): Set<number> {
  const first = lines.find(({ works }) => works);
  return new Set(
    lines
      .filter(({ works, start, end }) => works && (start !== first?.start || end !== first.end))
      .map(({ day }) => day),
  );
}

const parseJson = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
};

/**
 * A workspace's own week from its synced row (JSON text in SQLite), or undefined when it follows the user's. A day list
 * without hours takes the user's hours for those days, as `core/settings.effectiveWorkWeek` does; hours without days
 * keep the user's days.
 */
export function workspaceWeekOf(
  row: { work_days: unknown; work_hours: unknown },
  user: WorkWeekValue,
): WorkWeekValue | undefined {
  const days = someDaysSchema.safeParse(parseJson(row.work_days)).data;
  const hours = weeklySpansSchema.safeParse(parseJson(row.work_hours)).data;
  if (!days && !hours) return undefined;
  return { work_days: days ?? user.work_days, work_hours: hours ?? user.work_hours };
}
