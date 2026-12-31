// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { addDays, isoDate, type LocalDate, parseIsoDate } from '../time/zone.js';
import {
  egyptMayLag,
  gregorianOf,
  HIJRI_TABLE_YEARS,
  hijriMonthLength,
  hijriMonthStart,
  hijriOf,
  LOW_MOON_MINUTES,
  RAMADAN,
  SHAWWAL,
  umAlQura,
} from './hijri.js';
import { HIJRI_YEARS } from './hijri-table.js';

const date = (text: string) => parseIsoDate(text) as LocalDate;

/** The Umm al-Qura day of the engine's own ICU, which the table was generated from (SPIKE-09). */
const engine = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
});
/**
 * Hermes hands the calendar to the system and may ignore one it lacks without an error (SPIKE-09): the comparison runs
 * only where the engine really reads Umm al-Qura. The table itself needs no `Intl`, so the other tests run everywhere.
 */
const engineHasUmAlQura = engine.resolvedOptions().calendar === 'islamic-umalqura';
function engineHijri(day: LocalDate) {
  const parts: Record<string, number> = {};
  const noon = new Date(Date.UTC(day.year, day.month - 1, day.day, 12));
  for (const { type, value } of engine.formatToParts(noon)) {
    if (type !== 'literal') parts[type] = Number.parseInt(value, 10);
  }
  return { year: parts.year, month: parts.month, day: parts.day };
}

describe('the Umm al-Qura table', () => {
  test.skipIf(!engineHasUmAlQura)(
    'agrees with the engine on every day of every year it holds',
    () => {
      const first = hijriMonthStart(HIJRI_TABLE_YEARS.first, 1) as LocalDate;
      const last = gregorianOf({
        year: HIJRI_TABLE_YEARS.last,
        month: 12,
        day: hijriMonthLength(HIJRI_TABLE_YEARS.last, 12) as number,
      }) as LocalDate;
      let mismatches = 0;
      for (let day = first; isoDate(day) <= isoDate(last); day = addDays(day, 1)) {
        const ours = hijriOf(day);
        const theirs = engineHijri(day);
        if (
          ours?.year !== theirs.year ||
          ours?.month !== theirs.month ||
          ours?.day !== theirs.day
        ) {
          mismatches += 1;
        }
      }
      expect(mismatches).toBe(0);
    },
  );

  test('holds 1440–1480 AH, one row per year, each year 354 or 355 days', () => {
    expect(HIJRI_TABLE_YEARS).toEqual({ first: 1440, last: 1480 });
    expect(HIJRI_YEARS).toHaveLength(41);
    for (const [, , lengths] of HIJRI_YEARS) {
      const days = [...lengths].reduce((sum, digit) => sum + (digit === '1' ? 30 : 29), 0);
      expect([354, 355]).toContain(days);
    }
  });

  test.each([
    // SPIKE-09: the computed first days of Ramadan and Shawwal.
    [1446, RAMADAN, '2025-03-01'],
    [1446, SHAWWAL, '2025-03-30'],
    [1447, RAMADAN, '2026-02-18'],
    [1447, SHAWWAL, '2026-03-20'],
    [1448, RAMADAN, '2027-02-08'],
    [1448, SHAWWAL, '2027-03-09'],
    [1449, RAMADAN, '2028-01-28'],
    [1449, SHAWWAL, '2028-02-26'],
  ])('%i month %i starts on %s', (year, month, start) => {
    expect(isoDate(hijriMonthStart(year, month) as LocalDate)).toBe(start);
  });

  test('converts both ways', () => {
    expect(umAlQura.toHijri(date('2027-02-08'))).toEqual({ year: 1448, month: 9, day: 1 });
    expect(umAlQura.toHijri(date('2027-03-08'))).toEqual({ year: 1448, month: 9, day: 29 });
    expect(umAlQura.fromHijri({ year: 1448, month: 9, day: 29 })).toEqual(date('2027-03-08'));
    expect(umAlQura.fromHijri({ year: 1449, month: 9, day: 1 })).toEqual(date('2028-01-28'));
  });

  test('refuses what it does not hold', () => {
    expect(hijriOf(date('2018-09-10'))).toBeNull();
    expect(() => umAlQura.toHijri(date('2018-01-01'))).toThrow(RangeError);
    const after = addDays(hijriMonthStart(1480, 12) as LocalDate, 30);
    expect(hijriOf(after)).toBeNull();
    expect(hijriMonthStart(1439, 1)).toBeNull();
    expect(hijriMonthStart(1447, 13)).toBeNull();
    expect(hijriMonthLength(1447, 0)).toBeNull();
    expect(hijriMonthLength(1500, 1)).toBeNull();
    // Ramadan 1448 has 29 days.
    expect(gregorianOf({ year: 1448, month: 9, day: 30 })).toBeNull();
    expect(gregorianOf({ year: 1448, month: 9, day: 0 })).toBeNull();
    expect(gregorianOf({ year: 1600, month: 1, day: 1 })).toBeNull();
  });
});

describe('the months Egypt may start a day later', () => {
  test.each([
    // SPIKE-09, moon minutes after sunset in Cairo; Egypt started (or is forecast to start) one day later on each
    // `true`.
    [1446, RAMADAN, false],
    [1446, SHAWWAL, true],
    [1447, RAMADAN, true],
    [1447, SHAWWAL, false],
    [1448, RAMADAN, false],
    [1448, SHAWWAL, true],
    [1449, RAMADAN, false],
    [1449, SHAWWAL, true],
  ])('%i month %i: %s', (year, month, lag) => {
    expect(egyptMayLag(year, month)).toBe(lag);
  });

  test('marks only Ramadan, Shawwal and Dhu al-Hijja, under 30 minutes', () => {
    expect(LOW_MOON_MINUTES).toBe(30);
    expect(egyptMayLag(1447, 1)).toBeNull();
    expect(egyptMayLag(1447, 12)).toBe(false);
    expect(egyptMayLag(1300, RAMADAN)).toBeNull();
  });
});
