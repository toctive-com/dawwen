// SPDX-License-Identifier: AGPL-3.0-only
// `formatDue` in Arabic with both numeral systems (D-062) and in English (F4.3 Behavior 2, AC 6, T4.3-02).
import type { DueDescription } from '@dawwen/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createDueFormat, type DueFormatOptions, formatDue } from './index.js';

afterEach(() => vi.unstubAllGlobals());

const make = (options: Partial<DueFormatOptions> = {}) =>
  createDueFormat({ locale: 'ar', timeZone: 'Africa/Cairo', ...options });
const ar = make();
const arab = make({ numerals: 'arab' });
const en = make({ locale: 'en' });

const upcoming = (
  fields: Partial<Extract<DueDescription, { kind: 'upcoming' }>>,
): DueDescription => ({
  kind: 'upcoming',
  day: 'today',
  date: '2027-01-14',
  time: null,
  part: null,
  year: false,
  ...fields,
});
const overdue = (
  fields: Partial<Extract<DueDescription, { kind: 'overdue' }>>,
): DueDescription => ({
  kind: 'overdue',
  say: 'count',
  days: 0,
  date: '2027-01-14',
  time: null,
  part: null,
  year: false,
  ...fields,
});

describe('the label in ar (Western digits), ar (Arabic-Indic digits) and en', () => {
  test.each<[string, DueDescription, string, string, string]>([
    [
      'today with an afternoon time',
      upcoming({ time: { hour: 15, minute: 0 }, part: 'afternoon' }),
      'النهارده 3 العصر',
      'النهارده ٣ العصر',
      'Today, 3:00 PM',
    ],
    [
      'tomorrow morning with minutes',
      upcoming({ day: 'tomorrow', time: { hour: 9, minute: 30 }, part: 'morning' }),
      'بكرة 9:30 الصبح',
      'بكرة ٩:٣٠ الصبح',
      'Tomorrow, 9:30 AM',
    ],
    [
      'noon',
      upcoming({ time: { hour: 12, minute: 0 }, part: 'noon' }),
      'النهارده 12 الضهر',
      'النهارده ١٢ الضهر',
      'Today, 12:00 PM',
    ],
    [
      'Maghrib',
      upcoming({ time: { hour: 18, minute: 5 }, part: 'evening' }),
      'النهارده 6:05 المغرب',
      'النهارده ٦:٠٥ المغرب',
      'Today, 6:05 PM',
    ],
    [
      'after midnight',
      upcoming({ time: { hour: 2, minute: 0 }, part: 'night' }),
      'النهارده 2 بالليل',
      'النهارده ٢ بالليل',
      'Today, 2:00 AM',
    ],
    [
      'the day after tomorrow',
      upcoming({ day: 'after_tomorrow', date: '2027-01-15' }),
      'بعد بكرة',
      'بعد بكرة',
      'In 2 days',
    ],
    [
      'a weekday this week',
      upcoming({ day: 'weekday', date: '2027-01-14' }),
      'الخميس',
      'الخميس',
      'Thursday',
    ],
    [
      'a date beyond a week',
      upcoming({ day: 'date', date: '2027-01-20' }),
      '20 يناير',
      '٢٠ يناير',
      'January 20',
    ],
    [
      'a date in another year',
      upcoming({ day: 'date', date: '2028-01-15', year: true }),
      '15 يناير 2028',
      '١٥ يناير ٢٠٢٨',
      'January 15, 2028',
    ],
    ['overdue today, no time', overdue({}), 'متأخرة', 'متأخرة', 'Overdue'],
    [
      'overdue since a time today',
      overdue({ say: 'time', time: { hour: 15, minute: 0 }, part: 'afternoon' }),
      'متأخرة من 3 العصر',
      'متأخرة من ٣ العصر',
      'Overdue since 3:00 PM',
    ],
    ['overdue a day', overdue({ days: 1 }), 'متأخرة يوم', 'متأخرة يوم', '1 day overdue'],
    ['overdue two days', overdue({ days: 2 }), 'متأخرة يومين', 'متأخرة يومين', '2 days overdue'],
    ['overdue a week', overdue({ days: 7 }), 'متأخرة 7 أيام', 'متأخرة ٧ أيام', '7 days overdue'],
    [
      'overdue more than a week: the date',
      overdue({ say: 'date', days: 8, date: '2027-01-06' }),
      'متأخرة من 6 يناير',
      'متأخرة من ٦ يناير',
      'Overdue since January 6',
    ],
    [
      'overdue a day with a time: the count',
      overdue({ days: 1, time: { hour: 9, minute: 0 }, part: 'morning' }),
      'متأخرة يوم',
      'متأخرة يوم',
      '1 day overdue',
    ],
    [
      'overdue since a time, but none given: the count',
      overdue({ say: 'time' }),
      'متأخرة',
      'متأخرة',
      'Overdue',
    ],
    [
      'the end of the week',
      { kind: 'week_end', next: false, date: '2027-01-15' },
      'آخر الأسبوع',
      'آخر الأسبوع',
      'End of the week',
    ],
    [
      'the end of next week',
      { kind: 'week_end', next: true, date: '2027-01-22' },
      'آخر الأسبوع الجاي',
      'آخر الأسبوع الجاي',
      'End of next week',
    ],
    [
      'the end of the month',
      { kind: 'month_end', next: false, date: '2027-01-31' },
      'آخر الشهر',
      'آخر الشهر',
      'End of the month',
    ],
    [
      'the end of next month',
      { kind: 'month_end', next: true, date: '2027-02-28' },
      'آخر الشهر الجاي',
      'آخر الشهر الجاي',
      'End of next month',
    ],
    ['fuzzy', { kind: 'fuzzy', near: false, date: '2027-01-14' }, 'قريب', 'قريب', 'Soon'],
    [
      'fuzzy, its day passed',
      { kind: 'fuzzy', near: true, date: '2027-01-14' },
      'قرّب',
      'قرّب',
      'Due soon',
    ],
  ])('%s', (_name, due, latin, arabic, english) => {
    expect(ar(due).text).toBe(latin);
    expect(arab(due).text).toBe(arabic);
    expect(en(due).text).toBe(english);
  });
});

test('the tone marks overdue and near deadlines', () => {
  expect(ar(overdue({})).tone).toBe('overdue');
  expect(ar({ kind: 'fuzzy', near: true, date: '2027-01-14' }).tone).toBe('near');
  expect(ar({ kind: 'fuzzy', near: false, date: '2027-01-14' }).tone).toBe('normal');
  expect(ar(upcoming({})).tone).toBe('normal');
});

test('a 24-hour clock shows the time without a day part', () => {
  const due = upcoming({ time: { hour: 15, minute: 30 }, part: 'afternoon' });
  expect(make({ clock: 24 })(due).text).toBe('النهارده 15:30');
  expect(make({ locale: 'en', clock: 24 })(due).text).toBe('Today, 15:30');
});

describe('the Hijri date, secondary and only when enabled', () => {
  // 2027-01-14 is 6 Sha'ban 1448 in Umm al-Qura.
  const due = upcoming({});

  test('off by default', () => {
    expect(ar(due).hijri).toBeNull();
  });

  test('none for a fuzzy deadline, whose stored day is not a due day', () => {
    expect(
      make({ hijri: true })({ kind: 'fuzzy', near: false, date: '2027-01-14' }).hijri,
    ).toBeNull();
  });

  test('day and month, in the reader’s digits', () => {
    expect(make({ hijri: true })(due).hijri).toBe('6 شعبان');
    expect(make({ hijri: true, numerals: 'arab' })(due).hijri).toBe('٦ شعبان');
    expect(make({ hijri: true, locale: 'en' })(due).hijri).toMatch(/^Sha\S?ban 6$/);
  });

  test('nothing on an engine without the calendar', () => {
    const format = make({ hijri: true });
    vi.stubGlobal('Intl', undefined);
    expect(format(due).hijri).toBeNull();
  });
});

test('formatDue formats one label', () => {
  expect(formatDue(overdue({ days: 2 }), { locale: 'ar', timeZone: 'Africa/Cairo' })).toEqual({
    text: 'متأخرة يومين',
    hijri: null,
    tone: 'overdue',
  });
});
