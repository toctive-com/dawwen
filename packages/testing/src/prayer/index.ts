// SPDX-License-Identifier: AGPL-3.0-only
// The prayer-timetable checks of F5.6 (T5.6-08), written once and run in every engine that computes prayer times:
// Node (Vitest in `packages/core`), the browser engines of the web build and the desktop webviews (Playwright in
// `apps/mobile/parity`), and Hermes on a phone (the on-device core-parity screen of 06-quality §2.1, T0.7-22).
//
// Plain ECMAScript only: no Node API, no `Intl`, no import of another workspace package, so the same code runs in all
// of them. The function under test is passed in.
import {
  GOLDEN_CITIES,
  GOLDEN_DAYS,
  GOLDEN_TOLERANCE_MIN,
  type GoldenCity,
  type GoldenDay,
} from './fixtures/timetable.gen.js';

export {
  GOLDEN_CITIES,
  GOLDEN_DAYS,
  GOLDEN_TOLERANCE_MIN,
  PRINTED_SOURCES,
  type GoldenCity,
  type GoldenDay,
  type GoldenTag,
  type GoldenTimes,
} from './fixtures/timetable.gen.js';

/** The order of the times of a day, and of every row of the golden table. */
export const TIMETABLE_NAMES = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type TimetableName = (typeof TIMETABLE_NAMES)[number];

export interface TimetableDate {
  year: number;
  month: number;
  day: number;
}

export interface TimetableLocation {
  latitude: number;
  longitude: number;
}

/** The shape of `core/time/prayer.ts` `prayerTimes`. */
export type ComputeTimetable = (
  date: TimetableDate,
  location: TimetableLocation,
) => Readonly<Record<TimetableName, Date>>;

export interface TimetableMismatch {
  date: string;
  city: GoldenCity;
  name: TimetableName;
  /** The reference, `HH:MM` on the Cairo wall clock. */
  expected: string;
  /** Computed minus expected, in minutes. */
  differenceMin: number;
}

const MINUTE = 60_000;

/** `'2026-04-24'` → `{year: 2026, month: 4, day: 24}`. */
export function parseDate(text: string): TimetableDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new RangeError(`Not a date: ${text}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** The instant of a wall-clock time of the golden table: `clock` on `date` at the row's UTC offset. */
export function goldenInstant(date: string, clock: string, utcOffset: string): Date {
  const { year, month, day } = parseDate(date);
  const time = /^(\d{2}):(\d{2})$/.exec(clock);
  const offset = /^([+-])(\d{2}):(\d{2})$/.exec(utcOffset);
  if (!time || !offset) throw new RangeError(`Not a time and offset: ${clock} ${utcOffset}`);
  const offsetMin = (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3]));
  const localMin = Number(time[1]) * 60 + Number(time[2]);
  return new Date(Date.UTC(year, month - 1, day) + (localMin - offsetMin) * MINUTE);
}

/**
 * Every time of `days` that `compute` puts more than the tolerance away from the reference: the independent times
 * (`'times'`, every row) or the printed ones (`'printed'`, the rows that have them). Empty when all agree.
 */
export function compareWithGolden(
  compute: ComputeTimetable,
  {
    reference = 'times',
    days = GOLDEN_DAYS,
    toleranceMin = GOLDEN_TOLERANCE_MIN,
  }: {
    reference?: 'times' | 'printed';
    days?: readonly GoldenDay[];
    toleranceMin?: number;
  } = {},
): TimetableMismatch[] {
  const mismatches: TimetableMismatch[] = [];
  for (const row of days) {
    const expected = reference === 'printed' ? row.printed : row.times;
    if (!expected) continue;
    const computed = compute(parseDate(row.date), GOLDEN_CITIES[row.city]);
    TIMETABLE_NAMES.forEach((name, index) => {
      const clock = expected[index] as string;
      const differenceMin =
        (computed[name].getTime() - goldenInstant(row.date, clock, row.utcOffset).getTime()) /
        MINUTE;
      if (!(Math.abs(differenceMin) <= toleranceMin)) {
        mismatches.push({ date: row.date, city: row.city, name, expected: clock, differenceMin });
      }
    });
  }
  return mismatches;
}

/** The names whose time is not strictly after the one before it: empty for a well-ordered day. */
export function orderingViolations(times: Readonly<Record<TimetableName, Date>>): string[] {
  const violations: string[] = [];
  for (let index = 1; index < TIMETABLE_NAMES.length; index += 1) {
    const before = TIMETABLE_NAMES[index - 1] as TimetableName;
    const after = TIMETABLE_NAMES[index] as TimetableName;
    if (!(times[before].getTime() < times[after].getTime()))
      violations.push(`${before} ≥ ${after}`);
  }
  return violations;
}

/** Mulberry32: a small seeded generator, so that a property test fails the same way on every run and engine. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface ParityCase {
  date: TimetableDate;
  location: TimetableLocation;
}

/**
 * The inputs every engine computes for the parity check (F5.6 AC 2): the golden days, every fifth day of 2026–2028 in
 * the three cities, and seeded random days and places across Egypt (22–31.7° N, 24.7–36.9° E) from 1990 to 2099.
 */
export function parityCases(randomCount = 300, seed = 0x5f6): ParityCase[] {
  const cases: ParityCase[] = GOLDEN_DAYS.map((row) => ({
    date: parseDate(row.date),
    location: GOLDEN_CITIES[row.city],
  }));
  const cities = Object.values(GOLDEN_CITIES);
  for (let time = Date.UTC(2026, 0, 1); time < Date.UTC(2029, 0, 1); time += 5 * 86_400_000) {
    const at = new Date(time);
    const date = { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
    for (const location of cities) cases.push({ date, location });
  }
  const random = seededRandom(seed);
  for (let index = 0; index < randomCount; index += 1) {
    const at = new Date(Date.UTC(1990, 0, 1) + Math.floor(random() * 40_177) * 86_400_000);
    cases.push({
      date: { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() },
      // Four decimals, as the city dataset stores them.
      location: {
        latitude: Math.round((22 + random() * 9.7) * 10_000) / 10_000,
        longitude: Math.round((24.7 + random() * 12.2) * 10_000) / 10_000,
      },
    });
  }
  return cases;
}

/** The computed instants of `cases`, in minutes since 1970, six per case in `TIMETABLE_NAMES` order. */
export function parityVector(
  compute: ComputeTimetable,
  cases: readonly ParityCase[] = parityCases(),
): number[] {
  return cases.flatMap(({ date, location }) => {
    const times = compute(date, location);
    return TIMETABLE_NAMES.map((name) => times[name].getTime() / MINUTE);
  });
}

/** A short FNV-1a digest of a parity vector, for an engine that can only report a line of text (Hermes, T0.7-22). */
export function parityDigest(vector: readonly number[]): string {
  let hash = 0x811c9dc5;
  for (const value of vector) {
    const text = `${value};`;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  }
  return `${vector.length}:${hash.toString(16).padStart(8, '0')}`;
}
