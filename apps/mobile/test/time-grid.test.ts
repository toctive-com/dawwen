// SPDX-License-Identifier: AGPL-3.0-only
import { barSpan, daysMoved, minutesMoved, slotBox, weekOf } from '../src/time-grid';

const HOURS = { first: 8, last: 20, height: 48 };

test('a week starts on its first day and has seven days', () => {
  expect(weekOf('2026-12-29', 6)).toEqual([
    '2026-12-26',
    '2026-12-27',
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
  ]);
  expect(weekOf('2026-12-26', 0)[0]).toBe('2026-12-20');
  expect(weekOf('2026-12-26', 1)[0]).toBe('2026-12-21');
});

test('a block stands at its hours, cut to the hours of the grid, and never thinner than half an hour', () => {
  expect(slotBox(9 * 60, 10 * 60 + 30, HOURS)).toEqual({ top: 48, height: 72 });
  expect(slotBox(6 * 60, 9 * 60, HOURS)).toEqual({ top: 0, height: 48 });
  expect(slotBox(19 * 60, 23 * 60, HOURS)).toEqual({ top: 528, height: 48 });
  expect(slotBox(10 * 60, 10 * 60 + 5, HOURS)).toEqual({ top: 96, height: 24 });
});

test('a drag to the right goes forward in English and back in Arabic', () => {
  expect(daysMoved(175, 175, 'ltr')).toBe(1);
  expect(daysMoved(175, 175, 'rtl')).toBe(-1);
  expect(daysMoved(-360, 175, 'rtl')).toBe(2);
  // Less than half a column is no move.
  expect(daysMoved(80, 175, 'rtl')).toBe(0);
  expect(Object.is(daysMoved(80, 175, 'rtl'), 0)).toBe(true);
  expect(daysMoved(500, 0, 'ltr')).toBe(0);
});

test('a drag down moves the time in steps of a quarter of an hour', () => {
  expect(minutesMoved(48, 48)).toBe(60);
  expect(minutesMoved(-13, 48)).toBe(-15);
  expect(minutesMoved(5, 48)).toBe(0);
  expect(minutesMoved(20, 48, 30)).toBe(30);
  expect(minutesMoved(20, 0)).toBe(0);
});

test('a bar of the timeline is cut to its axis, and a bar outside it is not shown', () => {
  expect(barSpan('2026-12-29', '2027-01-12', '2026-12-26', 28)).toEqual({
    start: '10.71%',
    width: '53.57%',
  });
  expect(barSpan('2026-12-20', '2027-01-02', '2026-12-26', 28)).toEqual({
    start: '0%',
    width: '28.57%',
  });
  expect(barSpan('2026-12-26', '2026-12-26', '2026-12-26', 28)?.width).toBe('3.57%');
  expect(barSpan('2027-02-01', '2027-02-10', '2026-12-26', 28)).toBeUndefined();
  expect(barSpan('2026-11-01', '2026-11-10', '2026-12-26', 28)).toBeUndefined();
});
