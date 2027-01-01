// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { isoDate } from '../time/zone.js';
import {
  builtInDays,
  copticEaster,
  HOLIDAY_KEY_MAX,
  HOLIDAY_KEY_PATTERN,
  HOLIDAY_KEYS,
  HOLIDAYS,
  holidayKeyOf,
} from './holidays.js';

const datesOf = (year: number, key: string) =>
  builtInDays(year)
    .filter((day) => day.key === key)
    .map((day) => [isoDate(day.start), isoDate(day.end)]);

describe('Ramadan and the Eids, computed (Umm al-Qura; Egypt may differ by a day until the owner confirms)', () => {
  test.each([
    // Ramadan: the whole month.
    [2026, 'ramadan', '2026-02-18', '2026-03-19'],
    [2027, 'ramadan', '2027-02-08', '2027-03-08'],
    [2028, 'ramadan', '2028-01-28', '2028-02-25'],
    // Eid al-Fitr: 1–3 Shawwal.
    [2026, 'eid_fitr', '2026-03-20', '2026-03-22'],
    [2027, 'eid_fitr', '2027-03-09', '2027-03-11'],
    [2028, 'eid_fitr', '2028-02-26', '2028-02-28'],
    // Eid al-Adha: 10–13 Dhu al-Hijja, after Arafat on the 9th.
    [2026, 'eid_adha', '2026-05-27', '2026-05-30'],
    [2027, 'eid_adha', '2027-05-16', '2027-05-19'],
    [2028, 'eid_adha', '2028-05-05', '2028-05-08'],
    [2026, 'arafat', '2026-05-26', '2026-05-26'],
    [2027, 'hijri_new_year', '2027-06-06', '2027-06-06'],
    [2027, 'mawlid', '2027-08-14', '2027-08-14'],
  ])('%i %s: %s – %s', (year, key, start, end) => {
    expect(datesOf(year, key)).toEqual([[start, end]]);
  });

  test('are computed rows, unconfirmed, with the Egyptian lag mark of their month', () => {
    const [ramadan1447] = builtInDays(2026).filter((day) => day.key === 'ramadan');
    expect(ramadan1447).toMatchObject({
      kind: 'ramadan',
      name: 'رمضان',
      source: 'computed',
      confirmed: false,
      hijri_year: 1447,
      // Egypt started it on 19 February 2026, one day after the computed date.
      egypt_may_lag: true,
    });
    const [mawlid] = builtInDays(2027).filter((day) => day.key === 'mawlid');
    expect(mawlid?.egypt_may_lag).toBeNull();
  });
});

describe('Egyptian public holidays (D-041), curated', () => {
  test.each([
    ['coptic_christmas', '01-07'],
    ['january_25', '01-25'],
    ['sinai_liberation', '04-25'],
    ['labour_day', '05-01'],
    ['june_30', '06-30'],
    ['july_23', '07-23'],
    ['armed_forces_day', '10-06'],
  ])('%s falls on %s every year', (key, day) => {
    for (const year of [2026, 2027, 2028]) {
      expect(datesOf(year, key)).toEqual([[`${year}-${day}`, `${year}-${day}`]]);
    }
    const [row] = builtInDays(2027).filter((holiday) => holiday.key === key);
    expect(row).toMatchObject({ kind: 'public_holiday', source: 'curated', confirmed: false });
  });

  test.each([
    [2025, '2025-04-20'],
    [2026, '2026-04-12'],
    [2027, '2027-05-02'],
    [2028, '2028-04-16'],
  ])('Coptic Easter %i is %s, Sham el-Nessim the day after', (year, easter) => {
    expect(isoDate(copticEaster(year))).toBe(easter);
    const monday = new Date(`${easter}T00:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() + 1);
    expect(datesOf(year, 'sham_el_nessim')).toEqual([
      [monday.toISOString().slice(0, 10), monday.toISOString().slice(0, 10)],
    ]);
  });

  test('a year lists its holidays in date order', () => {
    const days = builtInDays(2027).map((day) => isoDate(day.start));
    expect(days).toEqual([...days].sort());
    expect(days).toHaveLength(HOLIDAY_KEYS.length);
  });

  test('a Gregorian year with two Islamic new years gets both', () => {
    // 1 Muharram falls on 2 January 2041 and again on 22 December 2041.
    expect(datesOf(2041, 'hijri_new_year').length).toBe(2);
  });

  test('a year outside the Hijri table keeps its Gregorian holidays', () => {
    const keys = builtInDays(2010).map((day) => day.key);
    expect(keys).toContain('sham_el_nessim');
    expect(keys).not.toContain('ramadan');
  });
});

describe('holidayKeyOf', () => {
  test('reads a stored name, its English name or the key', () => {
    expect(holidayKeyOf('شم النسيم')).toBe('sham_el_nessim');
    expect(holidayKeyOf(' عيد الفطر ')).toBe('eid_fitr');
    expect(holidayKeyOf('إجازة', 'Armed Forces Day')).toBe('armed_forces_day');
    expect(holidayKeyOf('labour_day')).toBe('labour_day');
    expect(holidayKeyOf('إجازة الشركة', null)).toBeNull();
    expect(holidayKeyOf('إجازة الشركة')).toBeNull();
    expect(holidayKeyOf('')).toBeNull();
  });

  test('folds spelling and digits and finds the holiday inside a longer name', () => {
    expect(holidayKeyOf('عيد الاضحي المبارك')).toBe('eid_adha');
    expect(holidayKeyOf('إجازة 6 اكتوبر')).toBe('armed_forces_day');
    expect(holidayKeyOf('ذكرى ٢٣ يوليو')).toBe('july_23');
    expect(holidayKeyOf('المولد النبوي')).toBe('mawlid');
    expect(holidayKeyOf('', 'Eid al Fitr 1448')).toBe('eid_fitr');
    expect(holidayKeyOf('أي اسم', null, 'sham_el_nessim')).toBe('sham_el_nessim');
    expect(holidayKeyOf('شم النسيم', null, 'not_a_key')).toBe('sham_el_nessim');
  });

  test('every holiday has an Arabic and an English name', () => {
    for (const key of HOLIDAY_KEYS) {
      expect(HOLIDAYS[key].name).toMatch(/[\u0600-\u06FF]/);
      expect(HOLIDAYS[key].name_alt).toMatch(/^[A-Z0-9]/);
    }
  });
});

test('every built-in key fits the format that calendar_overrides.holiday_key checks', () => {
  const format = new RegExp(HOLIDAY_KEY_PATTERN);
  for (const key of HOLIDAY_KEYS) {
    expect(key, key).toMatch(format);
    expect(key.length).toBeLessThanOrEqual(HOLIDAY_KEY_MAX);
  }
  for (const bad of ['June_30', '30_june', 'june__30', 'june_', '_june', 'june-30', 'عيد', '']) {
    expect(bad, bad).not.toMatch(format);
  }
});
