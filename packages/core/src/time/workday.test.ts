// SPDX-License-Identifier: AGPL-3.0-only
// The target day of a postpone (T5.3-01): the next workday after the user-day, under the D-097 all-days default and an
// owner-set Friday + Saturday off. The reference week is Saturday-first: Thu 2027-01-14, Fri 01-15, Sun 01-17.
import { describe, expect, test } from 'vitest';
import {
  type CalendarProvider,
  type HijriCalendar,
  type PrayerTimes,
  resolveContext,
} from './context.js';
import { isWorkday, nextWorkday, postponeTarget } from './workday.js';
import { fromLocal, isoDate, type LocalDate, parseIsoDate } from './zone.js';

const unused = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const hijri: HijriCalendar = { toHijri: unused('toHijri'), fromHijri: unused('fromHijri') };
const calendar: CalendarProvider = { days: unused('calendar') };
/** Fajr at 04:52 Cairo time every day (F5.3 AC 7's example). */
const fajrAt0452 = (date: LocalDate): PrayerTimes => {
  const fajr = fromLocal({ ...date, hour: 4, minute: 52 }, 'Africa/Cairo').instant;
  return { fajr, sunrise: fajr, dhuhr: fajr, asr: fajr, maghrib: fajr, isha: fajr };
};

const ALL_DAYS = { work_days: [6, 0, 1, 2, 3, 4, 5] };
const FRI_SAT_OFF = { work_days: [0, 1, 2, 3, 4] };
const day = (text: string): LocalDate => {
  const date = parseIsoDate(text);
  if (!date) throw new Error(text);
  return date;
};

const context = (now: string, work_days?: number[], day_rollover?: 'fajr' | 'midnight') =>
  resolveContext({
    now: new Date(now),
    prayer_times: fajrAt0452,
    hijri,
    calendar,
    time_prefs: {
      ...(work_days ? { work_days } : {}),
      ...(day_rollover ? { day_rollover } : {}),
    },
  });

describe('nextWorkday', () => {
  test.each([
    ['Thursday, all days', '2027-01-14', ALL_DAYS, '2027-01-15'],
    ['Thursday, Fri+Sat off', '2027-01-14', FRI_SAT_OFF, '2027-01-17'],
    ['Wednesday, Fri+Sat off', '2027-01-13', FRI_SAT_OFF, '2027-01-14'],
    ['Friday, Fri+Sat off', '2027-01-15', FRI_SAT_OFF, '2027-01-17'],
    ['the last day of a year', '2027-12-31', ALL_DAYS, '2028-01-01'],
  ])('%s', (_, from, week, to) => {
    expect(isoDate(nextWorkday(day(from), week))).toBe(to);
  });

  test('skips a day off of the resolver (T7.2-02, D-041) after the weekend', () => {
    const holiday = (date: LocalDate) => isoDate(date) === '2027-01-17';
    expect(isoDate(nextWorkday(day('2027-01-14'), FRI_SAT_OFF, holiday))).toBe('2027-01-18');
    expect(isWorkday(day('2027-01-17'), FRI_SAT_OFF, holiday)).toBe(false);
    expect(isWorkday(day('2027-01-17'), FRI_SAT_OFF)).toBe(true);
    expect(isWorkday(day('2027-01-15'), FRI_SAT_OFF)).toBe(false);
  });

  test('a week without workdays, or a resolver that marks every day off, gives the next day', () => {
    expect(isoDate(nextWorkday(day('2027-01-14'), { work_days: [] }))).toBe('2027-01-15');
    expect(isoDate(nextWorkday(day('2027-01-14'), ALL_DAYS, () => true))).toBe('2027-01-15');
  });
});

describe('postponeTarget', () => {
  test.each([
    // [F4.5-AC8]: a short swipe on Thursday 14:00 and on Friday 01:00 (before Fajr) both land on the same day.
    [
      '[F4.5-AC8] Thursday 14:00, Fri+Sat off',
      '2027-01-14T12:00:00.000Z',
      FRI_SAT_OFF,
      '2027-01-17',
    ],
    [
      '[F4.5-AC8] Friday 01:00 before Fajr, Fri+Sat off',
      '2027-01-14T23:00:00.000Z',
      FRI_SAT_OFF,
      '2027-01-17',
    ],
    ['[F4.5-AC8] Thursday 14:00, all days', '2027-01-14T12:00:00.000Z', ALL_DAYS, '2027-01-15'],
    [
      '[F4.5-AC8] Friday 01:00 before Fajr, all days',
      '2027-01-14T23:00:00.000Z',
      ALL_DAYS,
      '2027-01-15',
    ],
    ['Friday 05:10 after Fajr, all days', '2027-01-15T03:10:00.000Z', ALL_DAYS, '2027-01-16'],
  ])('%s', (_, now, week, to) => {
    expect(isoDate(postponeTarget(context(now, week.work_days)))).toBe(to);
  });

  test('under day_rollover=midnight, Friday 01:00 is Friday', () => {
    const ctx = context('2027-01-14T23:00:00.000Z', ALL_DAYS.work_days, 'midnight');
    expect(isoDate(postponeTarget(ctx))).toBe('2027-01-16');
  });

  test('passes the days off of the resolver on', () => {
    const ctx = context('2027-01-14T12:00:00.000Z', FRI_SAT_OFF.work_days);
    expect(isoDate(postponeTarget(ctx, (date) => isoDate(date) === '2027-01-17'))).toBe(
      '2027-01-18',
    );
  });
});
