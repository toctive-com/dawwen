// SPDX-License-Identifier: AGPL-3.0-only
import type { Day } from '@dawwen/i18n';
import { expect, test } from 'vitest';
import {
  addDays,
  addMonths,
  clampDay,
  DEFAULT_WEEK_START,
  firstOfMonth,
  monthWeeks,
  startOfWeek,
  weekdayOf,
} from '../src/index.js';

test('[D-036] the week starts on Saturday unless the user chose another day', () => {
  expect(DEFAULT_WEEK_START).toBe(6);
  expect(weekdayOf('2026-12-19')).toBe(6);
  expect(startOfWeek('2026-12-24', 6)).toBe('2026-12-19');
  expect(startOfWeek('2026-12-19', 6)).toBe('2026-12-19');
  expect(startOfWeek('2026-12-24', 0)).toBe('2026-12-20');
  expect(startOfWeek('2026-12-24', 1)).toBe('2026-12-21');
});

test('a month view has six weeks that start on the first day of the week', () => {
  const weeks = monthWeeks('2026-12-19', 6);
  expect(weeks).toHaveLength(6);
  expect(weeks.every((week) => week.length === 7)).toBe(true);
  // 1 December 2026 is a Tuesday: Saturday, Sunday and Monday before it are empty.
  expect(weeks[0]).toEqual([
    undefined,
    undefined,
    undefined,
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
  ]);
  const days = weeks.flat().filter((day): day is Day => day !== undefined);
  expect(days).toHaveLength(31);
  expect(days.at(-1)).toBe('2026-12-31');
  expect(monthWeeks('2026-12-19', 2)[0]?.[0]).toBe('2026-12-01');
  // February 2026 starts on a Sunday and fits in four weeks; the rest is empty.
  expect(
    monthWeeks('2026-02-10', 0)
      .slice(4)
      .flat()
      .every((day) => day === undefined),
  ).toBe(true);
});

test('days and months move across the ends of months and years', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  expect(addMonths('2026-12-19', 1)).toBe('2027-01-19');
  expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
  expect(addMonths('2026-12-19', 12)).toBe('2027-12-19');
  expect(firstOfMonth('2026-12-19')).toBe('2026-12-01');
});

test('a day is kept between the first and the last that can be chosen', () => {
  expect(clampDay('2026-12-10', '2026-12-15')).toBe('2026-12-15');
  expect(clampDay('2026-12-20', undefined, '2026-12-18')).toBe('2026-12-18');
  expect(clampDay('2026-12-16', '2026-12-15', '2026-12-18')).toBe('2026-12-16');
});

test('refuses what is not a day', () => {
  expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
  expect(() => weekdayOf('hello' as Day)).toThrow(RangeError);
});
