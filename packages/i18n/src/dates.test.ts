// SPDX-License-Identifier: AGPL-3.0-only
import type { QuickDateKey } from '@dawwen/core';
import { expect, test } from 'vitest';
import {
  createFormat,
  createI18n,
  dateChipText,
  dateFieldTexts,
  dueFieldLabel,
  quickDateLabel,
} from './index.js';

const ar = createI18n({ locale: 'ar' });
const en = createI18n({ locale: 'en' });
const zone = 'Africa/Cairo';
const arFormat = createFormat({ locale: 'ar', timeZone: zone });
const enFormat = createFormat({ locale: 'en', timeZone: zone });
// Saturday 2027-01-09, 10:00 in Cairo; the day starts at Fajr, 05:20.
const relativeTo = { now: new Date('2027-01-09T08:00:00Z'), dayStart: '05:20' };

test('[F2.4-AC4] the chip shows the date first, then how it was said', () => {
  expect(
    dateChipText(ar, arFormat, { day: '2027-01-09', time: '12:32', relative: 'بعد الضهر' }),
  ).toBe('السبت، 9 يناير 12:32 م · بعد الضهر');
  expect(
    dateChipText(ar, arFormat, { day: '2027-01-15', time: null, relative: 'آخر الأسبوع' }),
  ).toBe('الجمعة، 15 يناير · آخر الأسبوع');
  expect(
    dateChipText(en, enFormat, { day: '2027-01-15', time: null, relative: 'End of the week' }),
  ).toBe('Friday, January 15 · End of the week');
});

test('without a phrase, a near day adds its word and a farther day shows the date only', () => {
  expect(dateChipText(ar, arFormat, { day: '2027-01-10', time: null }, { relativeTo })).toBe(
    'الأحد، 10 يناير · بكرة',
  );
  expect(dateChipText(en, enFormat, { day: '2027-01-09', time: null }, { relativeTo })).toBe(
    'Saturday, January 9 · Today',
  );
  // Four days ahead is a weekday, which the date already says.
  expect(dateChipText(ar, arFormat, { day: '2027-01-13', time: null }, { relativeTo })).toBe(
    'الأربعاء، 13 يناير',
  );
  expect(dateChipText(ar, arFormat, { day: '2027-01-13', time: null })).toBe('الأربعاء، 13 يناير');
});

test('[F2.4-AC5] before Fajr, «بكرة» is the calendar day of the moment (D-037)', () => {
  // 03:00 on Saturday 2027-01-09 is still Friday's day.
  const night = { now: new Date('2027-01-09T01:00:00Z'), dayStart: '05:20' };
  expect(dateChipText(ar, arFormat, { day: '2027-01-09', time: null }, { relativeTo: night })).toBe(
    'السبت، 9 يناير · بكرة',
  );
});

test('with a time, the same night before Fajr is still «النهارده»', () => {
  // 01:30 on Saturday 2027-01-16: the user-day is still Friday's until Fajr.
  const night = { now: new Date('2027-01-15T23:30:00Z'), dayStart: '05:20' };
  expect(
    dateChipText(ar, arFormat, { day: '2027-01-16', time: '03:00' }, { relativeTo: night }),
  ).toBe('السبت، 16 يناير 3:00 ص · النهارده');
  // The afternoon of the same calendar day is the day after sleep.
  expect(
    dateChipText(ar, arFormat, { day: '2027-01-16', time: '15:00' }, { relativeTo: night }),
  ).toBe('السبت، 16 يناير 3:00 م · بكرة');
  // Without a time, the day is the coming one.
  expect(dateChipText(ar, arFormat, { day: '2027-01-16', time: null }, { relativeTo: night })).toBe(
    'السبت، 16 يناير · بكرة',
  );
});

test('the year shows only for a day of another year', () => {
  expect(
    dateChipText(en, enFormat, { day: '2028-01-02', time: null }, { today: '2027-12-30' }),
  ).toBe('Sunday, January 2, 2028');
  expect(
    dateChipText(en, enFormat, { day: '2027-12-31', time: null }, { today: '2027-12-30' }),
  ).toBe('Friday, December 31');
});

test('Arabic-Indic digits when the reader chose them (D-062)', () => {
  const arab = createFormat({ locale: 'ar', numerals: 'arab', timeZone: zone });
  expect(
    dateChipText(createI18n({ locale: 'ar', numerals: 'arab' }), arab, {
      day: '2027-01-09',
      time: '12:32',
    }),
  ).toBe('السبت، ٩ يناير ١٢:٣٢ م');
});

// Every key of `QUICK_DATE_KEYS`; a new one fails the type of `QUICK_LABELS` in dates.ts before it gets here.
const QUICK_DATE_KEYS: readonly QuickDateKey[] = [
  'tomorrow',
  'after_dhuhr',
  'week_end',
  'next_week',
  'after_eid',
];

test('every quick chip of core has a label in both languages', () => {
  expect(QUICK_DATE_KEYS.map((key) => quickDateLabel(ar, key))).toEqual([
    'بكرة',
    'بعد الضهر',
    'آخر الأسبوع',
    'الأسبوع الجاي',
    'بعد العيد',
  ]);
  expect(QUICK_DATE_KEYS.map((key) => quickDateLabel(en, key))).toEqual([
    'Tomorrow',
    'After Dhuhr',
    'End of the week',
    'Next week',
    'After Eid',
  ]);
});

test('the editor has every label it needs', () => {
  const texts = dateFieldTexts(ar);
  expect(texts.done).toBe('تم');
  expect(texts.picker.previousMonth).toBe('الشهر السابق');
  expect(texts.time.dayPeriod).toBe('صباحًا أو مساءً');
  expect(dueFieldLabel(en)).toBe('Due date');
  for (const value of Object.values(dateFieldTexts(en)).flatMap((v) =>
    typeof v === 'string' ? [v] : Object.values(v),
  )) {
    expect(value).not.toBe('');
  }
});
