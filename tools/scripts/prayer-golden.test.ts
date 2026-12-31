// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  cairoClock,
  CITIES,
  DAYS,
  eventMinutes,
  NAMES,
  PRINTED,
  referenceDay,
  render,
  sunAt,
} from './prayer-golden.ts';

describe('the independent solar computation', () => {
  test('matches NOAA for the declination and equation of time at the 2026 solstices and equinox', () => {
    // NOAA solar calculator, 12:00 UTC: declination in degrees, equation of time in minutes.
    const at = (iso: string) => Date.parse(iso) / 86_400_000 + 2440587.5;
    const june = sunAt(at('2026-06-21T12:00:00Z'));
    expect(june.declination).toBeCloseTo(23.44, 1);
    expect(june.equationOfTime).toBeCloseTo(-1.7, 0);
    const november = sunAt(at('2026-11-03T12:00:00Z'));
    expect(november.equationOfTime).toBeCloseTo(16.4, 0);
    const march = sunAt(at('2026-03-20T12:00:00Z'));
    expect(Math.abs(march.declination)).toBeLessThan(0.2);
  });

  test('puts Dhuhr at the transit and the morning and evening events on either side of it', () => {
    const date = { year: 2026, month: 7, day: 29 };
    const transit = eventMinutes(date, CITIES.Cairo, 0);
    const sunrise = eventMinutes(date, CITIES.Cairo, -1);
    const sunset = eventMinutes(date, CITIES.Cairo, 1);
    expect(sunrise).toBeLessThan(transit);
    expect(sunset).toBeGreaterThan(transit);
    // The day is symmetric about the transit to within a minute.
    expect(Math.abs(transit - sunrise - (sunset - transit))).toBeLessThan(1);
  });

  test.each(Object.entries(PRINTED))(
    'agrees within ±1 min with the times printed in Egypt on %s',
    (date, { times }) => {
      const [year, month, day] = date.split('-').map(Number) as [number, number, number];
      for (const [city, row] of Object.entries(times) as [
        keyof typeof CITIES,
        readonly string[],
      ][]) {
        const computed = referenceDay({ year, month, day }, CITIES[city]);
        NAMES.forEach((name, index) => {
          const [clock] = cairoClock(computed[name]);
          const minutes = (text: string) => {
            const [hours = 0, mins = 0] = text.split(':').map(Number);
            return hours * 60 + mins;
          };
          expect(
            Math.abs(minutes(clock) - minutes(row[index] as string)),
            `${date} ${city} ${name}`,
          ).toBeLessThanOrEqual(1);
        });
      }
    },
  );

  test('reads the Cairo offset on both sides of the summer-time changes', () => {
    expect(cairoClock(new Date('2026-04-23T21:30:00Z'))).toEqual(['23:30', '+02:00']);
    expect(cairoClock(new Date('2026-04-23T22:30:00Z'))).toEqual(['01:30', '+03:00']);
    expect(cairoClock(new Date('2026-10-29T20:30:00Z'))).toEqual(['23:30', '+03:00']);
    expect(cairoClock(new Date('2026-10-29T21:30:00Z'))).toEqual(['23:30', '+02:00']);
  });

  test('lists each day once, in order', () => {
    const dates = DAYS.map(([date]) => date);
    expect(new Set(dates).size).toBe(dates.length);
    expect(dates).toEqual([...dates].sort());
  });
});

describe('the generated timetable', () => {
  test('is up to date (pnpm prayer:golden)', () => {
    const path = join(
      import.meta.dirname,
      '..',
      '..',
      'packages',
      'testing',
      'src',
      'prayer',
      'fixtures',
      'timetable.gen.ts',
    );
    expect(readFileSync(path, 'utf8')).toBe(render());
  });
});
