// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { engineHijri, hijriYears, moonLagMinutes, renderTable } from './hijri-table.ts';

describe('the moon after sunset in Cairo', () => {
  test.each([
    // SPIKE-09 (astronomy-engine 2, sea level): the eve of each computed first day.
    ['2025-02-28', 36],
    ['2025-03-29', 11],
    ['2026-02-17', 4],
    ['2026-03-19', 35],
    ['2027-02-07', 49],
    ['2027-03-08', 12],
    ['2028-01-27', 51],
    ['2028-02-25', 9],
    // The moon sets four minutes before the sun, so Ramadan 1449 cannot start on 27 January 2028.
    ['2028-01-26', -4],
  ])('on %s stays about %i minutes, within 2', (date, minutes) => {
    expect(Math.abs(moonLagMinutes(date) - minutes)).toBeLessThanOrEqual(2);
  });
});

describe('the generated table', () => {
  test('reads the engine', () => {
    expect(engineHijri(Date.UTC(2027, 1, 8))).toEqual({ year: 1448, month: 9, day: 1 });
  });

  test('is up to date (pnpm hijri:table)', () => {
    const path = join(
      import.meta.dirname,
      '..',
      '..',
      'packages',
      'core',
      'src',
      'calendar',
      'hijri-table.ts',
    );
    expect(readFileSync(path, 'utf8')).toBe(renderTable(hijriYears()));
  });

  test('writes one row per year', () => {
    const [row] = hijriYears(1448, 1448);
    expect(row).toEqual({
      year: 1448,
      start: '2026-06-16',
      lengths: '010110110101',
      moon: [50, 12, 18],
    });
    expect(renderTable(row ? [row] : [])).toContain(
      "  [1448, '2026-06-16', '010110110101', 50, 12, 18],",
    );
  });
});
