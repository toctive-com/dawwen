// SPDX-License-Identifier: AGPL-3.0-only
// Deadlines as the owner sees them (F4.3 Behaviors 1 and 2, T4.3-02): when an item becomes overdue for each
// `due_precision`, and what its due label says. This file decides the label; `@dawwen/i18n` `formatDue` writes it in
// Arabic or English with the reader's digits (D-062) and the Hijri date, since `core` holds no catalog.
// The stored day is never re-derived here: «آخر الأسبوع» or «قبل الخميس» are whatever day F2.4 stored (03-ai §5.4).
import type { PrayerTimes, ResolveContext } from './context.js';
import type { Precision } from './resolution.js';
import { type UserDayContext, userDayAt, weekStartOf } from './relative.js';
import {
  addDays,
  addMonths,
  daysBetween,
  daysInMonth,
  fromLocal,
  isoDate,
  type LocalDate,
  localDateOf,
  parseIsoDate,
  toLocal,
  weekdayOf,
} from './zone.js';

/** The deadline columns of `items` (02 §2.4), as the row or the sync client gives them. */
export interface DueFields {
  due_precision: Precision | null;
  /** An instant: ISO 8601 or a `Date`. */
  due_at: string | Date | null;
  /** A day in the user's zone, `YYYY-MM-DD`. */
  due_date: string | null;
}

/** What the due rules know: `now` is passed in, never read, as in the resolver (F2.4 Behavior 1). */
export type DueContext = UserDayContext & Pick<ResolveContext, 'now' | 'work_week'>;

/** A time on the wall clock of the user's zone. */
export interface WallClock {
  hour: number;
  minute: number;
}

/** «الصبح / الضهر / العصر / المغرب / بالليل»: said next to the clock time, never instead of it (F4.3 Behavior 2). */
export type DayPart = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night';

/** Overdue for this many user-days or fewer is said as a count («متأخرة يومين»); beyond it, the date. */
export const RELATIVE_DAYS = 7;

/** How the day of a deadline that is not overdue is said. */
export type DueDay =
  /** «النهارده», «بكرة», «بعد بكرة». */
  | 'today'
  | 'tomorrow'
  | 'after_tomorrow'
  /** «الخميس»: within the coming week. */
  | 'weekday'
  /** «15 يناير»: further away. */
  | 'date';

/** The label of a deadline, for `formatDue`. `date` is the due day (`YYYY-MM-DD`), for the Hijri secondary date. */
export type DueDescription =
  /** `fuzzy` is never overdue (Behavior 1): «قريب» until its day, «قرّب» after it. */
  | { kind: 'fuzzy'; near: boolean; date: string }
  /**
   * After the deadline. `days` counts user-days since the due day: 0 is a time that passed today (or a day that
   * ended at midnight, before the user-day rolled over). `say` is what the label gives: `time` for an exact deadline
   * that passed today («متأخرة من 3 العصر»), `count` up to `RELATIVE_DAYS` («متأخرة يومين»), else `date`
   * («متأخرة من 6 يناير»).
   */
  | {
      kind: 'overdue';
      say: 'time' | 'count' | 'date';
      days: number;
      date: string;
      time: WallClock | null;
      part: DayPart | null;
      year: boolean;
    }
  /** `week` due on the last workday of this or the next week (D-097, D-098): «آخر الأسبوع (الجاي)». */
  | { kind: 'week_end'; next: boolean; date: string }
  /** `month` due on the last day of this or the next month (`month_end_convention`): «آخر الشهر (الجاي)». */
  | { kind: 'month_end'; next: boolean; date: string }
  /** Any other deadline that is not overdue; `time` only for `exact`. `year` when not this year. */
  | {
      kind: 'upcoming';
      day: DueDay;
      date: string;
      time: WallClock | null;
      part: DayPart | null;
      year: boolean;
    };

const asInstant = (value: string | Date): Date => {
  const instant = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(instant.getTime())) throw new RangeError('Invalid due_at');
  return instant;
};

const asDay = (value: string): LocalDate => {
  const date = parseIsoDate(value);
  if (!date) throw new RangeError(`Invalid due_date: ${value}`);
  return date;
};

/** Local midnight at the start of `date`; on Egypt's spring-forward day (00:00 skipped) the first minute after. */
const startOf = (date: LocalDate, zone: string): Date =>
  fromLocal({ ...date, hour: 0, minute: 0 }, zone).instant;

/**
 * The part of the day of `instant`, by that day's prayer times as F2.4 R02 names them: Fajr to Dhuhr «الصبح», Dhuhr to
 * Asr «الضهر», Asr to Maghrib «العصر», Maghrib to Isha «المغرب», and from Isha to the next Fajr «بالليل». So a deadline
 * set to «العصر» reads «2:54 العصر» on a winter day, and 02:00 reads «2 بالليل».
 */
export function dayPartOf(instant: Date, prayers: PrayerTimes): DayPart {
  const time = instant.getTime();
  const reached = (prayer: Date) => time >= prayer.getTime();
  if (reached(prayers.isha) || !reached(prayers.fajr)) return 'night';
  if (reached(prayers.maghrib)) return 'evening';
  if (reached(prayers.asr)) return 'afternoon';
  if (reached(prayers.dhuhr)) return 'noon';
  return 'morning';
}

/** The deadline as one span of the user's time, or null without one. */
interface Deadline {
  precision: Precision;
  /** The day it is shown on. */
  day: LocalDate;
  /** `exact` only. */
  at: Date | null;
  /** The first instant at which it is overdue; null for `fuzzy`. */
  overdue_from: Date | null;
}

/**
 * Which column decides: `exact` reads `due_at` only. The other precisions read `due_date` when it is set, so a row that
 * has both shows and expires by its day; `due_at` alone is the D-114 case, «النهارده» said before Fajr and stored as the
 * instant the running user-day ends.
 */
function deadlineOf(due: DueFields, ctx: UserDayContext): Deadline | null {
  const precision = due.due_precision;
  if (!precision) return null;
  if (precision === 'exact') {
    if (!due.due_at) throw new RangeError('An exact deadline needs due_at');
    const at = asInstant(due.due_at);
    // Shown on its user-day: 02:00 is «النهارده 2 بالليل» the evening before (D-037).
    const day = userDayAt(at, ctx).date;
    return { precision, day, at, overdue_from: new Date(at.getTime() + 1) };
  }
  if (due.due_date) {
    const day = asDay(due.due_date);
    const overdue_from = precision === 'fuzzy' ? null : startOf(addDays(day, 1), ctx.zone);
    return { precision, day, at: null, overdue_from };
  }
  if (!due.due_at) throw new RangeError(`A ${precision} deadline needs due_date or due_at`);
  if (precision === 'fuzzy') {
    const at = asInstant(due.due_at);
    return { precision, day: userDayAt(at, ctx).date, at: null, overdue_from: null };
  }
  // D-114: a date-only «النهارده» said before Fajr is stored as the instant the running user-day ends. That instant
  // closes the day before its calendar day, whether it is Fajr or midnight.
  const end = asInstant(due.due_at);
  const day = addDays(localDateOf(end, ctx.zone), -1);
  return { precision, day, at: null, overdue_from: end };
}

/**
 * The first instant at which the item is overdue (F4.3 Behavior 1, in the user's zone): `exact` right after `due_at`;
 * `day`/`week`/`month` at the local midnight that ends `due_date` (AC 6: a Friday is overdue at Saturday 00:00).
 * Null for `fuzzy`, which is never overdue, and for an item without a deadline.
 */
export function overdueFrom(due: DueFields, ctx: UserDayContext): Date | null {
  return deadlineOf(due, ctx)?.overdue_from ?? null;
}

/** True when the deadline has passed at `ctx.now`. Done and cancelled items are the caller's to leave out. */
export function isOverdue(due: DueFields, ctx: DueContext): boolean {
  const from = overdueFrom(due, ctx);
  return from !== null && ctx.now.getTime() >= from.getTime();
}

const isLastDayOfMonth = (date: LocalDate) => date.day === daysInMonth(date.year, date.month);

const sameMonth = (a: LocalDate, b: LocalDate) => a.year === b.year && a.month === b.month;

/** «آخر الأسبوع (الجاي)» for a `week` deadline on the last workday of this or the next week; else null. */
function weekEnd(deadline: Deadline, today: LocalDate, ctx: DueContext): boolean | null {
  if (weekdayOf(deadline.day) !== ctx.work_week.last_work_day) return null;
  const weeks =
    daysBetween(
      weekStartOf(today, ctx.time_prefs.week_start),
      weekStartOf(deadline.day, ctx.time_prefs.week_start),
    ) / 7;
  return weeks === 0 ? false : weeks === 1 ? true : null;
}

/** «آخر الشهر (الجاي)» for a `month` deadline on the last day of this or the next month; else null. */
function monthEnd(deadline: Deadline, today: LocalDate): boolean | null {
  if (!isLastDayOfMonth(deadline.day)) return null;
  if (sameMonth(deadline.day, today)) return false;
  return sameMonth(deadline.day, addMonths({ ...today, day: 1 }, 1)) ? true : null;
}

const dueDayOf = (offset: number): DueDay => {
  if (offset <= 0) return 'today';
  if (offset === 1) return 'tomorrow';
  if (offset === 2) return 'after_tomorrow';
  return offset < RELATIVE_DAYS ? 'weekday' : 'date';
};

/**
 * The label of a deadline at `ctx.now` (F4.3 Behavior 2): overdue first, then «آخر الأسبوع» / «آخر الشهر» for a
 * `week` / `month` deadline on that day, then the day relative to the user-day (D-037) within the coming week and the
 * date beyond it. Null for an item without a deadline.
 */
export function describeDue(due: DueFields, ctx: DueContext): DueDescription | null {
  const deadline = deadlineOf(due, ctx);
  if (!deadline) return null;
  const today = userDayAt(ctx.now, ctx).date;
  const date = isoDate(deadline.day);
  if (deadline.precision === 'fuzzy') {
    return { kind: 'fuzzy', near: daysBetween(deadline.day, today) > 0, date };
  }
  const wall = deadline.at ? toLocal(deadline.at, ctx.zone) : null;
  const time = wall ? { hour: wall.hour, minute: wall.minute } : null;
  const part = deadline.at
    ? dayPartOf(deadline.at, ctx.prayer_times(localDateOf(deadline.at, ctx.zone)))
    : null;
  if (deadline.overdue_from && ctx.now.getTime() >= deadline.overdue_from.getTime()) {
    const days = Math.max(0, daysBetween(deadline.day, today));
    const say = days > RELATIVE_DAYS ? 'date' : days === 0 && time ? 'time' : 'count';
    return { kind: 'overdue', say, days, date, time, part, year: deadline.day.year !== today.year };
  }
  if (deadline.precision === 'week') {
    const next = weekEnd(deadline, today, ctx);
    if (next !== null) return { kind: 'week_end', next, date };
  }
  if (deadline.precision === 'month') {
    const next = monthEnd(deadline, today);
    if (next !== null) return { kind: 'month_end', next, date };
  }
  const day = dueDayOf(daysBetween(today, deadline.day));
  return { kind: 'upcoming', day, date, time, part, year: deadline.day.year !== today.year };
}
