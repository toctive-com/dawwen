// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  compareWithGolden,
  type ComputeTimetable,
  GOLDEN_CITIES,
  GOLDEN_DAYS,
  goldenInstant,
  orderingViolations,
  parityCases,
  parityDigest,
  parityVector,
  parseDate,
  PRINTED_SOURCES,
  seededRandom,
  TIMETABLE_NAMES,
  type TimetableName,
} from './index.js';

const cairoOffset = (instant: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find(({ type }) => type === 'timeZoneName')
    ?.value.replace('GMT', '');

/** A "computation" that returns the golden times themselves, moved by `shiftMin`. */
const fromGolden =
  (shiftMin = 0): ComputeTimetable =>
  (date, location) => {
    const text = `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
    const row = GOLDEN_DAYS.find(
      (day) => day.date === text && GOLDEN_CITIES[day.city] === location,
    );
    if (!row) throw new Error(`No golden row for ${text}`);
    const entries = TIMETABLE_NAMES.map((name, index) => [
      name,
      new Date(
        goldenInstant(row.date, row.times[index] as string, row.utcOffset).getTime() +
          shiftMin * 60_000,
      ),
    ]);
    return Object.fromEntries(entries) as Record<TimetableName, Date>;
  };

describe('the golden timetable (T5.6-08)', () => {
  it('covers Cairo, Alexandria and Aswan on every day it lists', () => {
    const byDate = new Map<string, string[]>();
    for (const { date, city } of GOLDEN_DAYS) byDate.set(date, [...(byDate.get(date) ?? []), city]);
    for (const cities of byDate.values()) expect(cities).toEqual(['Cairo', 'Alexandria', 'Aswan']);
    expect([...byDate.keys()]).toEqual([...byDate.keys()].sort());
  });

  it('has the days the clocks change, Ramadan days, seasons and the printed SPIKE-09 days', () => {
    const tags = new Set(GOLDEN_DAYS.flatMap(({ tags }) => tags));
    expect([...tags].sort()).toEqual(
      ['dst-after', 'dst-end', 'dst-eve', 'dst-start', 'printed', 'ramadan', 'season'].sort(),
    );
    const printed = GOLDEN_DAYS.filter(({ printed }) => printed).map(({ date }) => date);
    expect(new Set(printed)).toEqual(new Set(Object.keys(PRINTED_SOURCES)));
  });

  it('gives each row the offset of Africa/Cairo in the time-zone data of this engine', () => {
    for (const row of GOLDEN_DAYS) {
      for (const [index, clock] of row.times.entries()) {
        const instant = goldenInstant(row.date, clock, row.utcOffset);
        expect(cairoOffset(instant), `${row.date} ${row.city} ${index}`).toBe(row.utcOffset);
      }
    }
  });

  it('is summer time from the first day and winter time again the day after it ends', () => {
    const offsets = (tag: string) =>
      new Set(
        GOLDEN_DAYS.filter(({ tags }) => tags.includes(tag as never)).map((r) => r.utcOffset),
      );
    expect(offsets('dst-eve')).toEqual(new Set(['+02:00']));
    expect(offsets('dst-start')).toEqual(new Set(['+03:00']));
    expect(offsets('dst-end')).toEqual(new Set(['+03:00']));
    // `dst-after` follows both changes: 25 April (summer) and 30 October (winter).
    expect(offsets('dst-after')).toEqual(new Set(['+02:00', '+03:00']));
  });

  it('keeps every row in prayer order', () => {
    for (const row of GOLDEN_DAYS) {
      const times = fromGolden()(parseDate(row.date), GOLDEN_CITIES[row.city]);
      expect(orderingViolations(times), `${row.date} ${row.city}`).toEqual([]);
    }
  });

  // Two references that share nothing, the newspapers and the independent computation, agree within the tolerance:
  // the evidence that the independent computation is a fair golden reference.
  it('agrees with the times printed in Egypt within ±1 min', () => {
    expect(compareWithGolden(fromGolden(), { reference: 'printed' })).toEqual([]);
  });
});

describe('compareWithGolden', () => {
  it('passes the reference itself and a shift of one minute, and reports two', () => {
    expect(compareWithGolden(fromGolden())).toEqual([]);
    expect(compareWithGolden(fromGolden(1))).toEqual([]);
    expect(compareWithGolden(fromGolden(-1))).toEqual([]);
    const late = compareWithGolden(fromGolden(2));
    expect(late).toHaveLength(GOLDEN_DAYS.length * TIMETABLE_NAMES.length);
    expect(late[0]).toEqual({
      date: '2026-01-11',
      city: 'Cairo',
      name: 'fajr',
      expected: '05:20',
      differenceMin: 2,
    });
  });

  it('reports an invalid date as a mismatch, never as a pass', () => {
    const broken: ComputeTimetable = (date, location) => ({
      ...fromGolden()(date, location),
      isha: new Date(Number.NaN),
    });
    const mismatches = compareWithGolden(broken, { days: GOLDEN_DAYS.slice(0, 1) });
    expect(mismatches.map(({ name }) => name)).toEqual(['isha']);
  });

  it('skips the rows without printed times when comparing with them', () => {
    const rows = GOLDEN_DAYS.filter(({ printed }) => !printed).slice(0, 3);
    expect(compareWithGolden(fromGolden(5), { reference: 'printed', days: rows })).toEqual([]);
  });
});

describe('goldenInstant and parseDate', () => {
  it('reads the Cairo wall clock at the offset of the row', () => {
    expect(goldenInstant('2026-04-24', '04:46', '+03:00').toISOString()).toBe(
      '2026-04-24T01:46:00.000Z',
    );
    expect(goldenInstant('2026-01-11', '00:30', '+02:00').toISOString()).toBe(
      '2026-01-10T22:30:00.000Z',
    );
    expect(goldenInstant('2026-01-11', '12:00', '-05:30').toISOString()).toBe(
      '2026-01-11T17:30:00.000Z',
    );
  });

  it.each([
    ['2026-4-24', '04:46', '+03:00'],
    ['2026-04-24', '4:46', '+03:00'],
    ['2026-04-24', '04:46', '03:00'],
  ])('refuses %s %s %s', (date, clock, offset) => {
    expect(() => goldenInstant(date, clock, offset)).toThrow(RangeError);
  });
});

describe('orderingViolations', () => {
  it('names each pair out of order, equal times included', () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
    expect(
      orderingViolations({
        fajr: at(10),
        sunrise: at(5),
        dhuhr: at(20),
        asr: at(20),
        maghrib: at(30),
        isha: at(40),
      }),
    ).toEqual(['fajr ≥ sunrise', 'dhuhr ≥ asr']);
  });
});

describe('the parity inputs', () => {
  it('are the same on every call, and inside Egypt', () => {
    const cases = parityCases();
    expect(cases).toEqual(parityCases());
    expect(cases.length).toBe(GOLDEN_DAYS.length + 220 * 3 + 300);
    for (const { date, location } of cases) {
      expect(date.year).toBeGreaterThanOrEqual(1990);
      expect(date.year).toBeLessThanOrEqual(2099);
      expect(location.latitude).toBeGreaterThanOrEqual(22);
      expect(location.latitude).toBeLessThanOrEqual(31.7);
      expect(location.longitude).toBeGreaterThanOrEqual(24.7);
      expect(location.longitude).toBeLessThanOrEqual(36.9);
    }
  });

  it('give six minutes per case, and a digest that changes with any of them', () => {
    const cases = parityCases(0).slice(0, 4);
    const vector = parityVector(fromGolden(), cases);
    expect(vector).toHaveLength(24);
    expect(vector[0]).toBe(goldenInstant('2026-01-11', '05:20', '+02:00').getTime() / 60_000);
    expect(parityDigest(vector)).toMatch(/^24:[0-9a-f]{8}$/);
    expect(parityDigest(vector)).toBe(parityDigest([...vector]));
    expect(parityDigest(vector)).not.toBe(parityDigest(parityVector(fromGolden(1), cases)));
  });

  it('draw the same seeded numbers on every run', () => {
    const first = seededRandom(7);
    const second = seededRandom(7);
    const draws = Array.from({ length: 5 }, () => first());
    expect(draws).toEqual(Array.from({ length: 5 }, () => second()));
    for (const value of draws) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
