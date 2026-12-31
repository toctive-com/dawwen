// SPDX-License-Identifier: AGPL-3.0-only
// Overdue rules per `due_precision` and the due label (F4.3 Behaviors 1 and 2, AC 6, T4.3-02).
// The reference week, Saturday-first (D-036): Sat 2027-01-09 … Fri 2027-01-15; Cairo is UTC+2 in January.
import { describe, expect, test } from 'vitest';
import {
  type CalendarProvider,
  type HijriCalendar,
  type PrayerTimes,
  resolveContext,
  type ResolveContextInput,
} from './context.js';
import {
  dayPartOf,
  describeDue,
  type DueDescription,
  type DueFields,
  isOverdue,
  overdueFrom,
  RELATIVE_DAYS,
} from './due.js';
import { prayerTimes, prayerTimesAt } from './prayer.js';
import { fromLocal, type LocalDate, localDateOf } from './zone.js';

const unused = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const hijri: HijriCalendar = { toHijri: unused('toHijri'), fromHijri: unused('fromHijri') };
const calendar: CalendarProvider = { days: unused('calendar') };

/** The same prayer times every day, Cairo time: Fajr 04:50, Dhuhr 12:00, Asr 15:00, Maghrib 17:15, Isha 18:45. */
const fixedPrayers = (date: LocalDate): PrayerTimes => {
  const at = (hour: number, minute: number) =>
    fromLocal({ ...date, hour, minute }, 'Africa/Cairo').instant;
  const fajr = at(4, 50);
  return {
    fajr,
    sunrise: at(6, 30),
    dhuhr: at(12, 0),
    asr: at(15, 0),
    maghrib: at(17, 15),
    isha: at(18, 45),
  };
};

const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({ now: new Date(now), prayer_times: fixedPrayers, hijri, calendar, ...fields });

const exact = (due_at: string | Date): DueFields => ({
  due_precision: 'exact',
  due_at,
  due_date: null,
});
const dated = (due_precision: 'day' | 'week' | 'month' | 'fuzzy', due_date: string): DueFields => ({
  due_precision,
  due_at: null,
  due_date,
});
const NONE: DueFields = { due_precision: null, due_at: null, due_date: null };

/** Days off Friday and Saturday: the work week is Sunday to Thursday. */
const SUN_TO_THU = { time_prefs: { work_days: [0, 1, 2, 3, 4] } };

const WED_NOON = '2027-01-13T12:00:00+02:00';

const upcoming = (fields: Partial<Extract<DueDescription, { kind: 'upcoming' }>>) => ({
  kind: 'upcoming',
  time: null,
  part: null,
  year: false,
  ...fields,
});

describe('overdue per due_precision (Behavior 1)', () => {
  test('exact: overdue strictly after due_at', () => {
    const due = exact('2027-01-13T15:00:00+02:00');
    expect(isOverdue(due, context('2027-01-13T15:00:00+02:00'))).toBe(false);
    expect(isOverdue(due, context('2027-01-13T15:00:00.001+02:00'))).toBe(true);
    expect(overdueFrom(due, context(WED_NOON))).toEqual(new Date('2027-01-13T13:00:00.001Z'));
  });

  test('exact: due_at may be a Date', () => {
    const due = exact(new Date('2027-01-13T15:00:00+02:00'));
    expect(isOverdue(due, context('2027-01-13T16:00:00+02:00'))).toBe(true);
  });

  test('day: overdue at the local midnight that ends due_date', () => {
    const due = dated('day', '2027-01-13');
    expect(isOverdue(due, context('2027-01-13T23:59:59+02:00'))).toBe(false);
    expect(isOverdue(due, context('2027-01-14T00:00:00+02:00'))).toBe(true);
    expect(overdueFrom(due, context(WED_NOON))).toEqual(new Date('2027-01-13T22:00:00Z'));
  });

  test('AC 6: a week deadline on Friday is «آخر الأسبوع» and overdue at Saturday 00:00', () => {
    const due = dated('week', '2027-01-15');
    expect(describeDue(due, context(WED_NOON))).toEqual({
      kind: 'week_end',
      next: false,
      date: '2027-01-15',
    });
    expect(isOverdue(due, context('2027-01-15T23:59:00+02:00'))).toBe(false);
    expect(isOverdue(due, context('2027-01-16T00:00:00+02:00'))).toBe(true);
  });

  test('AC 6: with days off {Fri, Sat} the stored Thursday is «آخر الأسبوع», overdue at Friday 00:00', () => {
    const due = dated('week', '2027-01-14');
    expect(describeDue(due, context(WED_NOON, SUN_TO_THU))).toEqual({
      kind: 'week_end',
      next: false,
      date: '2027-01-14',
    });
    expect(isOverdue(due, context('2027-01-14T23:59:00+02:00', SUN_TO_THU))).toBe(false);
    expect(isOverdue(due, context('2027-01-15T00:00:00+02:00', SUN_TO_THU))).toBe(true);
  });

  test('month: overdue at the midnight after the stored day', () => {
    const due = dated('month', '2027-01-31');
    expect(isOverdue(due, context('2027-01-31T23:00:00+02:00'))).toBe(false);
    expect(isOverdue(due, context('2027-02-01T00:00:00+02:00'))).toBe(true);
  });

  test('fuzzy: never overdue', () => {
    const due = dated('fuzzy', '2027-01-13');
    expect(overdueFrom(due, context(WED_NOON))).toBeNull();
    expect(isOverdue(due, context('2027-03-01T12:00:00+02:00'))).toBe(false);
  });

  test('no deadline: never overdue and no label', () => {
    expect(overdueFrom(NONE, context(WED_NOON))).toBeNull();
    expect(isOverdue(NONE, context(WED_NOON))).toBe(false);
    expect(describeDue(NONE, context(WED_NOON))).toBeNull();
  });

  test('D-114: a day deadline stored as the instant the user-day ends is overdue at that instant', () => {
    // «النهارده» said Thursday 01:00, before Fajr: due when Wednesday's user-day ends, at Thursday's Fajr.
    const due: DueFields = {
      due_precision: 'day',
      due_at: '2027-01-14T04:50:00+02:00',
      due_date: null,
    };
    const night = context('2027-01-14T01:00:00+02:00');
    expect(overdueFrom(due, night)).toEqual(new Date('2027-01-14T02:50:00Z'));
    expect(describeDue(due, night)).toEqual(upcoming({ day: 'today', date: '2027-01-13' }));
    expect(isOverdue(due, context('2027-01-14T04:50:00+02:00'))).toBe(true);
    // The same rule with `day_rollover = midnight`: the instant is midnight and closes the day before.
    const midnight = { ...due, due_at: '2027-01-14T00:00:00+02:00' };
    expect(describeDue(midnight, context('2027-01-13T20:00:00+02:00'))).toMatchObject({
      day: 'today',
      date: '2027-01-13',
    });
  });

  test('a fuzzy deadline stored as an instant is near after its user-day', () => {
    const due: DueFields = {
      due_precision: 'fuzzy',
      due_at: '2027-01-13T10:00:00+02:00',
      due_date: null,
    };
    expect(overdueFrom(due, context(WED_NOON))).toBeNull();
    expect(describeDue(due, context(WED_NOON))).toEqual({
      kind: 'fuzzy',
      near: false,
      date: '2027-01-13',
    });
    expect(describeDue(due, context('2027-01-14T12:00:00+02:00'))).toMatchObject({ near: true });
  });

  test('a deadline that cannot be read is refused', () => {
    const ctx = context(WED_NOON);
    expect(() => describeDue({ ...NONE, due_precision: 'exact' }, ctx)).toThrow(/due_at/);
    expect(() => describeDue({ ...NONE, due_precision: 'week' }, ctx)).toThrow(/due_date/);
    expect(() => describeDue(dated('day', '2027-02-30'), ctx)).toThrow(/due_date/);
    expect(() => describeDue(exact('not a date'), ctx)).toThrow(/due_at/);
  });
});

describe('the user-day rollover (D-037)', () => {
  // Thursday 01:00 is before Fajr (04:50): the user-day is still Wednesday 13.
  const THU_0100 = '2027-01-14T01:00:00+02:00';

  test('a day deadline is overdue from midnight, counted 0 days until Fajr and 1 after', () => {
    const due = dated('day', '2027-01-13');
    expect(describeDue(due, context(THU_0100))).toEqual({
      kind: 'overdue',
      say: 'count',
      days: 0,
      date: '2027-01-13',
      time: null,
      part: null,
      year: false,
    });
    expect(describeDue(due, context('2027-01-14T04:50:00+02:00'))).toMatchObject({
      kind: 'overdue',
      days: 1,
    });
  });

  test('before Fajr, Thursday is still «بكرة»', () => {
    expect(describeDue(dated('day', '2027-01-14'), context(THU_0100))).toEqual(
      upcoming({ day: 'tomorrow', date: '2027-01-14' }),
    );
  });

  test('an exact time after midnight belongs to the evening before: «النهارده 2 بالليل»', () => {
    const due = exact('2027-01-14T02:00:00+02:00');
    expect(describeDue(due, context('2027-01-13T15:00:00+02:00'))).toEqual(
      upcoming({
        day: 'today',
        date: '2027-01-13',
        time: { hour: 2, minute: 0 },
        part: 'night',
      }),
    );
    expect(describeDue(due, context(THU_0100))).toMatchObject({ kind: 'upcoming', day: 'today' });
  });

  test('with `day_rollover = midnight`, Thursday 01:00 is Thursday', () => {
    const midnight = { time_prefs: { day_rollover: 'midnight' } };
    expect(describeDue(dated('day', '2027-01-14'), context(THU_0100, midnight))).toMatchObject({
      kind: 'upcoming',
      day: 'today',
    });
    expect(describeDue(dated('day', '2027-01-13'), context(THU_0100, midnight))).toMatchObject({
      kind: 'overdue',
      days: 1,
    });
  });
});

describe('the label (Behavior 2)', () => {
  const ctx = context(WED_NOON);

  test.each([
    ['2027-01-13', 'today'],
    ['2027-01-14', 'tomorrow'],
    ['2027-01-15', 'after_tomorrow'],
    ['2027-01-16', 'weekday'],
    ['2027-01-19', 'weekday'],
    ['2027-01-20', 'date'],
    ['2027-03-15', 'date'],
  ] as const)('a day deadline on %s is %s', (date, day) => {
    expect(describeDue(dated('day', date), ctx)).toEqual(upcoming({ day, date }));
  });

  test('a date in another year says the year', () => {
    expect(describeDue(dated('day', '2028-01-05'), ctx)).toMatchObject({
      day: 'date',
      year: true,
    });
  });

  test('an exact deadline carries its wall-clock time and day part', () => {
    expect(describeDue(exact('2027-01-13T15:30:00+02:00'), ctx)).toEqual(
      upcoming({
        day: 'today',
        date: '2027-01-13',
        time: { hour: 15, minute: 30 },
        part: 'afternoon',
      }),
    );
  });

  test('overdue counts user-days and keeps the time of an exact deadline', () => {
    expect(describeDue(exact('2027-01-13T09:00:00+02:00'), ctx)).toEqual({
      kind: 'overdue',
      say: 'time',
      days: 0,
      date: '2027-01-13',
      time: { hour: 9, minute: 0 },
      part: 'morning',
      year: false,
    });
    expect(describeDue(dated('day', '2026-12-20'), ctx)).toMatchObject({
      say: 'date',
      days: 24,
      year: true,
    });
    expect(describeDue(dated('day', '2027-01-11'), ctx)).toMatchObject({ say: 'count', days: 2 });
    expect(describeDue(dated('week', '2027-01-01'), ctx)).toMatchObject({
      kind: 'overdue',
      say: 'date',
      days: 12,
    });
  });

  test('overdue is a count up to 7 days and the date from 8 (one limit, `RELATIVE_DAYS`)', () => {
    expect(RELATIVE_DAYS).toBe(7);
    expect(describeDue(dated('day', '2027-01-06'), ctx)).toMatchObject({ say: 'count', days: 7 });
    expect(describeDue(dated('day', '2027-01-05'), ctx)).toMatchObject({ say: 'date', days: 8 });
    // An exact deadline from an earlier day is a count, not its time.
    expect(describeDue(exact('2027-01-12T09:00:00+02:00'), ctx)).toMatchObject({
      say: 'count',
      days: 1,
    });
  });

  test('a week deadline on the last workday of next week is «آخر الأسبوع الجاي»', () => {
    expect(describeDue(dated('week', '2027-01-22'), ctx)).toEqual({
      kind: 'week_end',
      next: true,
      date: '2027-01-22',
    });
  });

  test('a week deadline two weeks on, or not on the last workday, is a plain day', () => {
    expect(describeDue(dated('week', '2027-01-29'), ctx)).toEqual(
      upcoming({ day: 'date', date: '2027-01-29' }),
    );
    // R10 «أول الأسبوع الجاي» is the first workday: Saturday.
    expect(describeDue(dated('week', '2027-01-16'), ctx)).toEqual(
      upcoming({ day: 'weekday', date: '2027-01-16' }),
    );
  });

  test('a week deadline is «آخر الأسبوع» on its own day too', () => {
    expect(
      describeDue(dated('week', '2027-01-15'), context('2027-01-15T09:00:00+02:00')),
    ).toMatchObject({ kind: 'week_end', next: false });
  });

  test('a month deadline on the last day of this or next month is «آخر الشهر (الجاي)»', () => {
    expect(describeDue(dated('month', '2027-01-31'), ctx)).toEqual({
      kind: 'month_end',
      next: false,
      date: '2027-01-31',
    });
    expect(describeDue(dated('month', '2027-02-28'), ctx)).toEqual({
      kind: 'month_end',
      next: true,
      date: '2027-02-28',
    });
    // December to January crosses the year.
    expect(
      describeDue(dated('month', '2027-01-31'), context('2026-12-20T12:00:00+02:00')),
    ).toMatchObject({ kind: 'month_end', next: true });
  });

  test('a month deadline elsewhere is a plain day', () => {
    expect(describeDue(dated('month', '2027-03-31'), ctx)).toMatchObject({
      kind: 'upcoming',
      day: 'date',
    });
    // R11 «نص الشهر» is stored as a day, but a month deadline on the 15th still reads as its day.
    expect(describeDue(dated('month', '2027-01-15'), ctx)).toMatchObject({
      kind: 'upcoming',
      day: 'after_tomorrow',
    });
  });

  test('fuzzy: «قريب» until its day, «قرّب» after it', () => {
    const due = dated('fuzzy', '2027-01-13');
    expect(describeDue(due, ctx)).toEqual({ kind: 'fuzzy', near: false, date: '2027-01-13' });
    expect(describeDue(due, context('2027-01-14T12:00:00+02:00'))).toEqual({
      kind: 'fuzzy',
      near: true,
      date: '2027-01-13',
    });
  });

  // Cairo prayer times (Egyptian method): 2027-01-10 Fajr 05:20, Dhuhr 12:02, Asr 14:54, Maghrib 17:13, Isha 18:35;
  // 2027-07-10 (summer time, +03) Fajr 04:17, Dhuhr 13:00, Asr 16:36, Maghrib 19:59, Isha 21:31.
  test.each([
    ['winter', '2027-01-10T05:19:00+02:00', 'night'],
    ['winter', '2027-01-10T05:20:00+02:00', 'morning'],
    ['winter', '2027-01-10T12:01:00+02:00', 'morning'],
    ['winter', '2027-01-10T12:02:00+02:00', 'noon'],
    ['winter', '2027-01-10T14:53:00+02:00', 'noon'],
    ['winter', '2027-01-10T14:54:00+02:00', 'afternoon'],
    ['winter', '2027-01-10T17:12:00+02:00', 'afternoon'],
    ['winter', '2027-01-10T17:13:00+02:00', 'evening'],
    ['winter', '2027-01-10T18:34:00+02:00', 'evening'],
    ['winter', '2027-01-10T18:35:00+02:00', 'night'],
    ['winter', '2027-01-10T23:59:00+02:00', 'night'],
    ['summer', '2027-07-10T04:16:00+03:00', 'night'],
    ['summer', '2027-07-10T04:17:00+03:00', 'morning'],
    ['summer', '2027-07-10T12:30:00+03:00', 'morning'],
    ['summer', '2027-07-10T13:00:00+03:00', 'noon'],
    ['summer', '2027-07-10T16:00:00+03:00', 'noon'],
    ['summer', '2027-07-10T16:36:00+03:00', 'afternoon'],
    ['summer', '2027-07-10T19:00:00+03:00', 'afternoon'],
    ['summer', '2027-07-10T19:59:00+03:00', 'evening'],
    ['summer', '2027-07-10T21:31:00+03:00', 'night'],
  ] as const)('R02 day parts (%s): %s is %s', (_season, instant, part) => {
    const at = new Date(instant);
    expect(dayPartOf(at, prayerTimes(localDateOf(at, 'Africa/Cairo')))).toBe(part);
  });

  test('an exact deadline at «العصر» or «المغرب» is labelled by that prayer, winter and summer', () => {
    const cairo = { prayer_times: prayerTimesAt() };
    const winter = context('2027-01-10T09:00:00+02:00', cairo);
    expect(describeDue(exact('2027-01-10T14:54:00+02:00'), winter)).toMatchObject({
      time: { hour: 14, minute: 54 },
      part: 'afternoon',
    });
    expect(describeDue(exact('2027-01-10T17:13:00+02:00'), winter)).toMatchObject({
      part: 'evening',
    });
    // «العشا» is past Maghrib's span: «بالليل».
    expect(describeDue(exact('2027-01-10T18:35:00+02:00'), winter)).toMatchObject({
      part: 'night',
    });
    const summer = context('2027-07-10T09:00:00+03:00', cairo);
    expect(describeDue(exact('2027-07-10T16:00:00+03:00'), summer)).toMatchObject({
      part: 'noon',
    });
    expect(describeDue(exact('2027-07-10T19:30:00+03:00'), summer)).toMatchObject({
      part: 'afternoon',
    });
  });
});

describe('Cairo summer time (Egypt: last Friday of April to last Thursday of October)', () => {
  test('a Thursday deadline before spring-forward is overdue at the first minute of Friday', () => {
    // 2027-04-30 is the last Friday of April: 00:00–00:59 does not exist; 01:00 +03 is 22:00Z.
    const due = dated('day', '2027-04-29');
    expect(overdueFrom(due, context('2027-04-29T12:00:00+02:00'))).toEqual(
      new Date('2027-04-29T22:00:00Z'),
    );
    expect(isOverdue(due, context('2027-04-29T21:59:59Z'))).toBe(false);
    expect(isOverdue(due, context('2027-04-29T22:00:00Z'))).toBe(true);
  });

  test('a summer day deadline is overdue at local midnight, +03', () => {
    expect(overdueFrom(dated('day', '2027-07-01'), context(WED_NOON))).toEqual(
      new Date('2027-07-01T21:00:00Z'),
    );
  });

  test('on the fall-back night, the repeated 23:30 is still Thursday and the deadline ends at Friday 00:00', () => {
    // 2027-10-28 is the last Thursday of October: 23:00–23:59 happens twice, then Friday 00:00 is +02.
    const due = dated('day', '2027-10-28');
    expect(overdueFrom(due, context('2027-10-28T12:00:00+03:00'))).toEqual(
      new Date('2027-10-28T22:00:00Z'),
    );
    const second = context('2027-10-28T21:30:00Z'); // the second 23:30, at +02
    expect(isOverdue(due, second)).toBe(false);
    expect(
      describeDue(exact('2027-10-28T21:30:00Z'), context('2027-10-28T12:00:00+03:00')),
    ).toEqual(
      upcoming({ day: 'today', date: '2027-10-28', time: { hour: 23, minute: 30 }, part: 'night' }),
    );
  });
});
