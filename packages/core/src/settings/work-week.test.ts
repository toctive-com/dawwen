// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { readSettings } from './groups.js';
import { effectiveWorkWeek } from './work-week.js';

const usual = readSettings('time_prefs', {});
const FRIDAY = 5;

test('by default every day is a work day, and the week ends on Friday', () => {
  expect(effectiveWorkWeek(usual)).toEqual({
    work_days: [6, 0, 1, 2, 3, 4, 5],
    work_hours: usual.work_hours,
    weekend_days: [],
    last_work_day: FRIDAY,
  });
  expect(effectiveWorkWeek(usual, { work_days: null, work_hours: null })).toEqual(
    effectiveWorkWeek(usual),
  );
});

test('days off have no hours, and the week ends before them', () => {
  const user = readSettings('time_prefs', { work_days: [0, 1, 2, 3, 4] });
  expect(effectiveWorkWeek(user)).toEqual({
    work_days: [0, 1, 2, 3, 4],
    work_hours: [{ days: [0, 1, 2, 3, 4], start: '09:00', end: '21:00' }],
    weekend_days: [6, 5],
    last_work_day: 4,
  });
});

test('a workspace can have its own days and hours', () => {
  const evenings = [
    { days: [5], start: '17:00', end: '02:00' },
    { days: [1], start: '10:00', end: '12:00' },
  ];
  expect(effectiveWorkWeek(usual, { work_days: [4, 5], work_hours: evenings })).toEqual({
    work_days: [4, 5],
    work_hours: [evenings[0]],
    weekend_days: [6, 0, 1, 2, 3],
    last_work_day: FRIDAY,
  });
  expect(effectiveWorkWeek(usual, { work_days: [0], work_hours: null }).work_hours).toEqual([
    { days: [0], start: '09:00', end: '21:00' },
  ]);
  expect(effectiveWorkWeek(usual, { work_days: null, work_hours: evenings })).toMatchObject({
    work_hours: evenings,
    weekend_days: [],
  });
});

test('a workspace that is open when the user is off gets the usual hours', () => {
  const user = readSettings('time_prefs', {
    work_days: [0, 1],
    work_hours: [{ days: [0, 1], start: '10:00', end: '18:00' }],
  });
  expect(effectiveWorkWeek(user, { work_days: [1, 5], work_hours: null }).work_hours).toEqual([
    { days: [1], start: '10:00', end: '18:00' },
    { days: [5], start: '10:00', end: '18:00' },
  ]);
  const own = [{ days: [1], start: '08:00', end: '09:00' }];
  expect(effectiveWorkWeek(user, { work_days: [1, 5], work_hours: own }).work_hours).toEqual(own);
});

test('the order follows the first day of the week', () => {
  const user = { ...usual, week_start: 1 };
  expect(effectiveWorkWeek(user)).toMatchObject({
    work_days: [1, 2, 3, 4, 5, 6, 0],
    last_work_day: 0,
  });
});

test('[F0.9-AC11] a workspace with Sun–Thu 10:00–18:00 gets its own week, and the others keep the default', () => {
  const restaurant = {
    work_days: [0, 1, 2, 3, 4],
    work_hours: [{ days: [0, 1, 2, 3, 4], start: '10:00', end: '18:00' }],
  };
  const other = { work_days: null, work_hours: null };
  expect(effectiveWorkWeek(usual, restaurant)).toEqual({
    work_days: [0, 1, 2, 3, 4],
    work_hours: restaurant.work_hours,
    weekend_days: [6, FRIDAY],
    last_work_day: 4,
  });
  // A fresh owner: every day a work day at 09:00–21:00 (D-097), for every workspace that does not have its own.
  expect(effectiveWorkWeek(usual, other)).toEqual({
    work_days: [6, 0, 1, 2, 3, 4, 5],
    work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '21:00' }],
    weekend_days: [],
    last_work_day: FRIDAY,
  });
});
