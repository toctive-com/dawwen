// SPDX-License-Identifier: AGPL-3.0-only
// When a reminder fires (E4 F4.3 Behavior 4, T4.3-03): its rule, evaluated to `fire_at` in the owner's zone. Pure and
// deterministic: `now`, the zone, `brief_time` and the prayer times are passed in, never read, so a device and the
// server compute the same instant. The commands (`commands.ts`) store what this returns; the worker (T4.3-05) and the
// local notifications (T4.3-07) read `effectiveFireAt` of the row.
import type { DuePrecision, Prayer, ReminderRule, ReminderStatus } from '../enums.js';
import {
  type AnchorSpec,
  anchorFromColumns,
  anchorToInstant,
  nextAnchorInstant,
  type PrayerTimesOf,
} from '../time/anchor.js';
import {
  addDays,
  fromLocal,
  type LocalDate,
  localDateOf,
  parseIsoDate,
  toLocal,
  weekdayOf,
} from '../time/zone.js';

const MINUTE = 60_000;

/**
 * The most minutes a `relative_to_due` reminder may fire before the due time: 30 days. Further ahead is no reminder of
 * that deadline any more, and a mistyped offset would fire at once.
 */
export const MAX_REMINDER_LEAD_MIN = 43_200;

/** The due columns of the item a reminder belongs to (02 §2.4). */
export interface ReminderItem {
  due_at: string | null;
  due_date: string | null;
  due_precision: DuePrecision | null;
}

/** What the evaluation needs of the owner: `user_settings.timezone`, `planning_prefs.brief_time`, the prayer times. */
export interface ReminderClock {
  /** IANA zone of `user_settings.timezone`. */
  zone: string;
  /** `HH:MM`, `planning_prefs.brief_time`: when day-precision reminders fire (Behavior 4). */
  brief_time: string;
  /** The prayer times of a day at the owner's city (`prayerTimesAt(location)`). */
  prayerTimes: PrayerTimesOf;
}

/** The rule columns of a reminder, and `fire_at` where the rule needs it (an `absolute` time, a prayer anchor's day). */
export interface ReminderTiming {
  rule: ReminderRule;
  offset_min: number | null;
  anchor: Prayer | null;
  /**
   * `absolute`: the moment it fires. `prayer_anchor`: names the day of the anchor, the day of the prayer whose anchor
   * this is (`anchorDayOf`); missing, the item's due day, else the next anchor from now. `relative_to_due`: ignored,
   * the due time decides.
   */
  fire_at?: string | null | undefined;
  /** `prayer_anchor`: the anchor's day, before `fire_at` (an edit that keeps the day while the offset changes). */
  on?: LocalDate | undefined;
}

/** Why a rule has no fire time. */
export type NoFireTime =
  /** `relative_to_due` on an item without a due date or time. */
  'no_due';

export type FireTime = { ok: true; fire_at: Date } | { ok: false; reason: NoFireTime };

/** `HH:MM` on `date` in `zone`: a time the spring change skips moves to the next valid minute, a repeated one is the first. */
export function wallTimeOn(date: LocalDate, time: string, zone: string): Date {
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  return fromLocal({ ...date, hour, minute }, zone).instant;
}

/** The day of an item's deadline in `zone`: `due_date`, or the day of `due_at`. Null without a due. */
export function dueDayOf(item: ReminderItem, zone: string): LocalDate | null {
  if (item.due_date !== null) return parseIsoDate(item.due_date);
  return item.due_at === null ? null : localDateOf(new Date(item.due_at), zone);
}

/**
 * The day of the prayer whose anchor fired or fires at `fireAt`: the anchor minus its offset is the adhan, whose day in
 * `zone` is the anchor's day. So «قبل الفجر بساعتين» at 01:30 belongs to that day's Fajr, and a late «بعد العشا» after
 * midnight to the evening before.
 */
export function anchorDayOf(fireAt: Date, offsetMin: number, zone: string): LocalDate {
  return localDateOf(new Date(fireAt.getTime() - offsetMin * MINUTE), zone);
}

/** The `AnchorSpec` of a `prayer_anchor` reminder's columns. */
export const anchorSpecOf = (anchor: Prayer, offsetMin: number): AnchorSpec =>
  anchorFromColumns(anchor, offsetMin);

/**
 * When a reminder with `timing` on `item` fires, in the owner's zone (Behavior 4):
 * - `absolute`: `fire_at` as given.
 * - `relative_to_due`: `offset_min` before `due_at` for an exact deadline (none: at it); for a day, week, month or fuzzy
 *   one, `offset_min` before `brief_time` on the due day (none: at `brief_time`), so a day-precision task reminds in the
 *   morning of its day (DST: a skipped wall time moves to the next valid minute, a repeated one fires once, the first).
 * - `prayer_anchor`: the adhan of `anchor` on the anchor's day, moved by `offset_min` elapsed minutes (`anchorToInstant`):
 *   the day of `fire_at` when given (`anchorDayOf`), else the item's due day, else the next one at or after `now`.
 */
export function evaluateReminder(
  timing: ReminderTiming,
  item: ReminderItem,
  clock: ReminderClock,
  now: Date,
): FireTime {
  switch (timing.rule) {
    case 'absolute': {
      if (!timing.fire_at) throw new RangeError('An absolute reminder needs fire_at');
      return { ok: true, fire_at: new Date(timing.fire_at) };
    }
    case 'relative_to_due': {
      const lead = (timing.offset_min ?? 0) * MINUTE;
      if (item.due_precision === 'exact' && item.due_at !== null) {
        return { ok: true, fire_at: new Date(new Date(item.due_at).getTime() - lead) };
      }
      const day = dueDayOf(item, clock.zone);
      if (!day) return { ok: false, reason: 'no_due' };
      const morning = wallTimeOn(day, clock.brief_time, clock.zone);
      return { ok: true, fire_at: new Date(morning.getTime() - lead) };
    }
    case 'prayer_anchor': {
      if (timing.anchor === null || timing.offset_min === null) {
        throw new RangeError('A prayer anchor needs its prayer and offset');
      }
      const spec = anchorSpecOf(timing.anchor, timing.offset_min);
      const day =
        timing.on ??
        (timing.fire_at
          ? anchorDayOf(new Date(timing.fire_at), timing.offset_min, clock.zone)
          : dueDayOf(item, clock.zone));
      if (day) return { ok: true, fire_at: anchorToInstant(day, spec, clock.prayerTimes) };
      return {
        ok: true,
        fire_at: nextAnchorInstant(now, spec, clock.zone, clock.prayerTimes).instant,
      };
    }
  }
}

/** A stored reminder, as `recomputeFireAt` and `effectiveFireAt` read it. */
export interface ReminderRow {
  rule: ReminderRule;
  offset_min: number | null;
  anchor: Prayer | null;
  fire_at: string;
  status: ReminderStatus;
  snoozed_until: string | null;
}

/**
 * `fire_at` again, after the item's due changed or the owner's zone, place or `brief_time` did (Behavior 4: "Changing
 * `due_at` recomputes dependent reminders; wall-clock reminders are recomputed on zone/DST rule changes"):
 * - `absolute` keeps its wall clock: 18:00 in `previousZone` becomes 18:00 in the new zone (F4.3 Behavior 10, the
 *   owner chose "the new place"). In the same zone the instant stays, also in the hour that autumn repeats.
 * - `relative_to_due` follows the due (and `brief_time`); `no_due` when the item has none any more.
 * - `prayer_anchor` stays on its day (read in `previousZone`) and takes that day's prayer times at the current place.
 */
export function recomputeFireAt(
  row: ReminderRow,
  item: ReminderItem,
  clock: ReminderClock,
  now: Date,
  previousZone: string = clock.zone,
): FireTime {
  switch (row.rule) {
    case 'absolute': {
      if (previousZone === clock.zone) return { ok: true, fire_at: new Date(row.fire_at) };
      const wall = toLocal(new Date(row.fire_at), previousZone);
      return { ok: true, fire_at: fromLocal(wall, clock.zone).instant };
    }
    case 'relative_to_due':
      return evaluateReminder(row, item, clock, now);
    case 'prayer_anchor': {
      const offset = row.offset_min ?? 0;
      const day = anchorDayOf(new Date(row.fire_at), offset, previousZone);
      if (row.anchor === null) throw new RangeError('A prayer anchor needs its prayer');
      return {
        ok: true,
        fire_at: anchorToInstant(day, anchorSpecOf(row.anchor, offset), clock.prayerTimes),
      };
    }
  }
}

/**
 * When the reminder fires next, or null when it waits for nothing (fired, cancelled). A snoozed one fires at
 * `snoozed_until`, and `fire_at` keeps the time of its rule, so that an undo of the snooze gives it back. The worker
 * (T4.3-05) materializes this into `scheduled_runs` and devices schedule it locally (T4.3-07).
 */
export function effectiveFireAt(row: Pick<ReminderRow, 'fire_at' | 'status' | 'snoozed_until'>) {
  if (row.status === 'snoozed') return row.snoozed_until;
  return row.status === 'scheduled' ? row.fire_at : null;
}

/**
 * The dedupe key of the notification of one firing (02 §2.8 `notifications.dedupe_key`, AC 2): one per reminder and
 * effective fire time. A restart sends it once; an undo that brings back a time that already fired sends nothing again,
 * because the key exists; a snooze or a new time is a new key.
 */
export const reminderDedupeKey = (reminderId: string, fireAt: string): string =>
  `reminder:${reminderId.toLowerCase()}:${new Date(fireAt).toISOString()}`;

// Snooze (Behavior 7): the options of the notification action and of the inbox.

/** «بعد الصلاة الجاية»: the next adhan plus this (AC 4: "Asr + 10 min (default offset)"). */
export const SNOOZE_AFTER_PRAYER_MIN = 10;

export const SNOOZE_CHOICES = ['10m', '1h', 'next_prayer', 'tomorrow_morning'] as const;
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number];

export interface SnoozeClock extends ReminderClock {
  /** `time_prefs.work_days` (0 = Sunday); every day by default (D-097). */
  work_days: readonly number[];
}

const PRAYERS: readonly Prayer[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

/** The adhan itself, as an anchor. */
const atAdhan = (prayer: Prayer): AnchorSpec => ({ prayer, relation: 'after', offset_min: 0 });

/**
 * Until when a snooze holds (Behavior 7): 10 min; 1 hour; «بعد الصلاة الجاية» = the next of the five adhans after
 * `now` + `SNOOZE_AFTER_PRAYER_MIN`; «بكرة الصبح» = `brief_time` on the next work day after today. The device computes
 * it when the button is pressed and sends it to `reminder.snooze`, so a press uploaded later keeps its moment.
 */
export function snoozeUntil(choice: SnoozeChoice, now: Date, clock: SnoozeClock): Date {
  switch (choice) {
    case '10m':
      return new Date(now.getTime() + 10 * MINUTE);
    case '1h':
      return new Date(now.getTime() + 60 * MINUTE);
    case 'next_prayer': {
      const next = PRAYERS.map(
        (prayer) => nextAnchorInstant(now, atAdhan(prayer), clock.zone, clock.prayerTimes).instant,
      )
        // An adhan at this very minute has passed for a person who presses «بعد الصلاة».
        .filter((adhan) => adhan.getTime() > now.getTime())
        .sort((a, b) => a.getTime() - b.getTime())[0];
      if (!next) throw new RangeError('No prayer after now: check the prayer times');
      return new Date(next.getTime() + SNOOZE_AFTER_PRAYER_MIN * MINUTE);
    }
    case 'tomorrow_morning': {
      const today = localDateOf(now, clock.zone);
      const days = clock.work_days.length > 0 ? clock.work_days : [0, 1, 2, 3, 4, 5, 6];
      let day = addDays(today, 1);
      for (let step = 1; step < 7 && !days.includes(weekdayOf(day)); step += 1) {
        day = addDays(today, step + 1);
      }
      return wallTimeOn(day, clock.brief_time, clock.zone);
    }
  }
}
