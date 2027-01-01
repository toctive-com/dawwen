// SPDX-License-Identifier: AGPL-3.0-only
// What the prayer display of F5.6 Behavior 6 shows (T5.6-05): the next prayer and the time left for the Today chip, and
// the markers of a calendar's days. No React here, so the tests read it directly. The times come from
// core/time/prayer only: the app never computes a prayer time itself.
import { type PrayerLocation, prayerTimes } from '@dawwen/core/prayer';
import { addDays, localDateOf, parseIsoDate, toLocal, weekdayOf } from '@dawwen/core/zone';
import type { Day } from '@dawwen/i18n';
import { TABLE_PRAYERS, type TablePrayer } from '../settings/content/time-model';

const MINUTE = 60_000;

export interface NextPrayer {
  prayer: TablePrayer;
  at: Date;
  /** Dhuhr of a Friday on the city's calendar, which people call Jumu'ah. */
  isJumuah: boolean;
}

const FRIDAY = 5;

/**
 * The first prayer after `now` on the calendar of `timeZone` (the chosen city's): today's, or tomorrow's Fajr once
 * Isha has passed. Between midnight and Fajr it is the Fajr of the new calendar day, which is the same prayer whatever
 * day boundary the user chose for «بكرة» (D-037): the boundary names days, it does not move prayers.
 */
export function nextPrayer(now: Date, place: PrayerLocation, timeZone: string): NextPrayer {
  const today = localDateOf(now, timeZone);
  const times = prayerTimes(today, place);
  const prayer = TABLE_PRAYERS.find((name) => times[name].getTime() > now.getTime());
  if (prayer) {
    return {
      prayer,
      at: times[prayer],
      isJumuah: prayer === 'dhuhr' && weekdayOf(today) === FRIDAY,
    };
  }
  return { prayer: 'fajr', at: prayerTimes(addDays(today, 1), place).fajr, isJumuah: false };
}

/**
 * Whole minutes until `at`, rounded up: a prayer 30 s away is "in 1 minute", never "in 0 minutes". The difference of two
 * instants, so a day when the clocks move has no hour too many or too few.
 */
export function minutesUntil(now: Date, at: Date): number {
  return Math.max(1, Math.ceil((at.getTime() - now.getTime()) / MINUTE));
}

/**
 * When screen readers hear the countdown: once at each of these minutes left, not every minute (the chip changes every
 * minute and is not a live region). More than an hour away, it is not said at all.
 */
export const ANNOUNCE_AT_MINUTES = [60, 30, 15, 5, 1] as const;

/** The step of `ANNOUNCE_AT_MINUTES` that `minutesLeft` is in: the smallest one that is not below it. Null past an hour. */
export function announcementStep(minutesLeft: number): number | null {
  let step: number | null = null;
  for (const at of ANNOUNCE_AT_MINUTES) if (minutesLeft <= at) step = at;
  return step;
}

/** A prayer on a calendar day: where a marker goes. */
export interface PrayerMarker {
  day: Day;
  prayer: TablePrayer;
  at: Date;
  /** Minutes after midnight on the wall clock of `timeZone`, for `slotBox` of time-grid.ts. */
  minutes: number;
}

/**
 * The five prayers of each day of a calendar view, on the calendar of `timeZone`. The calendar view (F4.5, T4.5-09)
 * draws them with `PrayerMarkers`; it passes them only when `religiousSwitches(…).prayerDisplay` is on.
 */
export function prayerMarkers(
  days: readonly Day[],
  place: PrayerLocation,
  timeZone: string,
): PrayerMarker[] {
  return days.flatMap((day) => {
    const date = parseIsoDate(day);
    if (!date) throw new RangeError(`Not a day: ${day}`);
    const times = prayerTimes(date, place);
    return TABLE_PRAYERS.map((prayer) => {
      const at = times[prayer];
      const { hour, minute } = toLocal(at, timeZone);
      return { day, prayer, at, minutes: hour * 60 + minute };
    });
  });
}
