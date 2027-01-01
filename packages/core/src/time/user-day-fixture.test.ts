// SPDX-License-Identifier: AGPL-3.0-only
// The F2.4 user-day helper (T2.4-02) against the shared «which user-day is instant X» table of
// `@dawwen/testing/fixtures/time/user-day` (T5.3-14, D-037, D-114): every row under both `day_rollover` values, once
// with the row's own Fajr and once with Cairo's computed prayer times.
import { USER_DAY_CASES, USER_DAY_ROWS } from '@dawwen/testing/fixtures/time/user-day';
import { describe, expect, test } from 'vitest';
import { readSettings } from '../settings/groups.js';
import type { PrayerTimes } from './context.js';
import { prayerTimes, prayerTimesAt } from './prayer.js';
import { userDay, userDayAt, type UserDayContext } from './relative.js';
import { isoDate, type LocalDate, parseIsoDate } from './zone.js';

const dateOf = (iso: string): LocalDate => {
  const date = parseIsoDate(iso);
  if (!date) throw new Error(`Not a date: ${iso}`);
  return date;
};

/** Prayer times that answer only the row's calendar date, so a lookup of any other day fails the test. */
const rowPrayers =
  (calendar: string, fajr: string) =>
  (date: LocalDate): PrayerTimes => {
    if (isoDate(date) !== calendar)
      throw new Error(`Prayer times of ${isoDate(date)} were not expected`);
    const unused = new Date(Number.NaN);
    return {
      fajr: new Date(fajr),
      sunrise: unused,
      dhuhr: unused,
      asr: unused,
      maghrib: unused,
      isha: unused,
    };
  };

const result = (instant: Date, ctx: UserDayContext) => {
  const day = userDayAt(instant, ctx);
  return {
    user_day: isoDate(day.date),
    calendar: isoDate(day.calendar),
    rollover: day.rollover?.toISOString() ?? null,
  };
};

describe('userDayAt on the shared user-day table', () => {
  test.each(USER_DAY_CASES)('$name', (c) => {
    const ctx: UserDayContext = {
      zone: c.row.zone,
      time_prefs: readSettings('time_prefs', { day_rollover: c.day_rollover }),
      prayer_times: rowPrayers(c.row.calendar, c.row.fajr),
    };
    const expected = {
      user_day: c.user_day,
      calendar: c.row.calendar,
      rollover: c.rollover === null ? null : new Date(c.rollover).toISOString(),
    };
    expect(result(new Date(c.row.instant), ctx)).toEqual(expected);
    // `userDay` is the same helper read at `now`.
    expect(isoDate(userDay({ ...ctx, now: new Date(c.row.instant) }).date)).toBe(c.user_day);
  });

  test.each(USER_DAY_CASES.filter((c) => c.row.zone === 'Africa/Cairo'))(
    '$name, with Cairo’s computed prayer times',
    (c) => {
      const ctx: UserDayContext = {
        zone: c.row.zone,
        time_prefs: readSettings('time_prefs', { day_rollover: c.day_rollover }),
        prayer_times: prayerTimesAt(),
      };
      expect(result(new Date(c.row.instant), ctx).user_day).toBe(c.user_day);
    },
  );

  test.each(USER_DAY_ROWS.filter((row) => row.zone === 'Africa/Cairo'))(
    '$name: the row’s Fajr is Cairo’s computed Fajr',
    (row) => {
      expect(prayerTimes(dateOf(row.calendar)).fajr.toISOString()).toBe(
        new Date(row.fajr).toISOString(),
      );
    },
  );
});
