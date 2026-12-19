// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { FakeClock, MOMENTS } from './clock.js';

function cairo(date: Date | string, options: Intl.DateTimeFormatOptions, calendar = 'gregory') {
  return new Intl.DateTimeFormat(`en-GB-u-ca-${calendar}`, {
    timeZone: 'Africa/Cairo',
    ...options,
  }).format(new Date(date));
}
const time = (date: Date | string) => cairo(date, { hour: '2-digit', minute: '2-digit' });
const weekday = (date: Date | string) => cairo(date, { weekday: 'long' });
const hijri = (date: Date | string) =>
  cairo(date, { day: 'numeric', month: 'numeric' }, 'islamic-umalqura');

test('stands still until it is moved', () => {
  const clock = new FakeClock(MOMENTS.lastMinuteOfDay);
  expect(clock.now()).toEqual(clock.now());
  clock.advance({ minutes: 1 });
  expect(time(clock.now())).toBe('00:00');
  clock.advance({ days: 1, hours: 2, seconds: 30 });
  expect(clock.now().toISOString()).toBe('2027-01-12T00:00:30.000Z');
  clock.set(MOMENTS.friday);
  expect(weekday(clock.now())).toBe('Friday');
});

test('callers cannot move it through a returned date', () => {
  const clock = new FakeClock();
  clock.now().setFullYear(1999);
  expect(clock.now().getFullYear()).toBe(2027);
});

test('rejects an invalid moment', () => {
  expect(() => new FakeClock('tomorrow')).toThrow(RangeError);
  expect(() => new FakeClock('2027-01-10T10:00:00')).toThrow(/UTC offset/);
  expect(() => {
    new FakeClock().advance({ days: Number.NaN });
  }).toThrow(RangeError);
});

test('every moment is written with the offset Cairo really has', () => {
  for (const [name, moment] of Object.entries(MOMENTS)) {
    expect(time(moment), name).toBe(moment.slice(11, 16));
  }
});

test('the moments fall on the days they are named after', () => {
  expect(weekday(MOMENTS.sundayMorning)).toBe('Sunday');
  expect(weekday(MOMENTS.friday)).toBe('Friday');
  expect(weekday(MOMENTS.saturday)).toBe('Saturday');
  expect(weekday(MOMENTS.lastMinuteOfWeek)).toBe('Friday');
  expect(weekday(MOMENTS.thursdayBeforeHoliday)).toBe('Thursday');
  expect(hijri(MOMENTS.ramadanDay10)).toMatch(/^10\/0?9/);
  const afterEidEve = new FakeClock(MOMENTS.eidEve);
  afterEidEve.advance({ days: 1 });
  expect(hijri(afterEidEve.now())).toMatch(/^0?1\/10/);
});

test('the clock changes happen one minute after their moments', () => {
  const clock = new FakeClock(MOMENTS.beforeSpringForward);
  clock.advance({ minutes: 1 });
  expect(time(clock.now())).toBe('01:00');
  clock.set(MOMENTS.beforeFallBack);
  clock.advance({ minutes: 1 });
  expect(time(clock.now())).toBe('23:00');
});
