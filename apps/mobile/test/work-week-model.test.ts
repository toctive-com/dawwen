// SPDX-License-Identifier: AGPL-3.0-only
// The work week of the shared control (F2.4, T2.4-10; D-097): stored spans ↔ one line per weekday.
import { readSettings } from '@dawwen/core/settings/groups';
import {
  dayHoursOf,
  differentDays,
  endsNextDay,
  sameWorkWeek,
  weekDays,
  workspaceWeekOf,
  workWeekOf,
  workWeekProblem,
  type WorkWeekValue,
} from '../src/settings/work-week-model';

const SATURDAY = 6;
const fresh = readSettings('time_prefs', {});
const DEFAULT: WorkWeekValue = { work_days: fresh.work_days, work_hours: fresh.work_hours };

describe('the lines of the week', () => {
  it('[T2.4-10] a fresh tenant works every day 09:00–21:00, the week from Saturday (D-036, D-097)', () => {
    const lines = dayHoursOf(DEFAULT, fresh.week_start);
    expect(lines.map(({ day }) => day)).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(
      lines.every(({ works, start, end }) => works && start === '09:00' && end === '21:00'),
    ).toBe(true);
    expect(workWeekOf(lines)).toEqual(DEFAULT);
  });

  it('follows the week start', () => {
    expect(weekDays(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(dayHoursOf(DEFAULT, 1).map(({ day }) => day)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });

  it('gives each day the hours of its span, and a day off the usual hours', () => {
    const value: WorkWeekValue = {
      work_days: [0, 1, 2, 3, 4, 6],
      work_hours: [
        { days: [0, 1, 2, 3], start: '09:00', end: '17:00' },
        { days: [4], start: '10:00', end: '14:00' },
      ],
    };
    const lines = dayHoursOf(value, SATURDAY);
    const byDay = new Map(lines.map((line) => [line.day, line]));
    expect(byDay.get(4)).toMatchObject({ works: true, start: '10:00', end: '14:00' });
    expect(byDay.get(5)).toMatchObject({ works: false, start: '09:00', end: '17:00' });
    // Saturday works but no span names it: the usual hours.
    expect(byDay.get(6)).toMatchObject({ works: true, start: '09:00', end: '17:00' });
  });

  it('stores one span per distinct pair of hours, in the order of the week, without the days off', () => {
    const lines = dayHoursOf(DEFAULT, SATURDAY).map((line) =>
      line.day === 5
        ? { ...line, works: false }
        : line.day === 4
          ? { ...line, start: '10:00', end: '02:00' }
          : line,
    );
    expect(workWeekOf(lines)).toEqual({
      work_days: [0, 1, 2, 3, 4, 6],
      work_hours: [
        { days: [0, 1, 2, 3, 6], start: '09:00', end: '21:00' },
        { days: [4], start: '10:00', end: '02:00' },
      ],
    });
  });

  it('has no stored form without a workday', () => {
    const lines = dayHoursOf(DEFAULT, SATURDAY).map((line) => ({ ...line, works: false }));
    expect(workWeekOf(lines)).toBeUndefined();
    expect(workWeekProblem(lines)).toBe('no_workday');
  });

  it('refuses a workday that starts when it ends, not a day off', () => {
    const lines = dayHoursOf(DEFAULT, SATURDAY);
    expect(workWeekProblem(lines)).toBeUndefined();
    const same = lines.map((line) => (line.day === 2 ? { ...line, end: '09:00' } : line));
    expect(workWeekProblem(same)).toBe('same_time');
    const off = same.map((line) => (line.day === 2 ? { ...line, works: false } : line));
    expect(workWeekProblem(off)).toBeUndefined();
  });

  it('knows an end before the start is on the next day', () => {
    expect(endsNextDay({ start: '18:00', end: '02:00' })).toBe(true);
    expect(endsNextDay({ start: '09:00', end: '21:00' })).toBe(false);
  });

  it('marks the workdays whose hours differ from the first workday', () => {
    const lines = dayHoursOf(DEFAULT, SATURDAY).map((line) =>
      line.day === 3 ? { ...line, start: '12:00' } : line,
    );
    expect([...differentDays(lines)]).toEqual([3]);
    expect(differentDays(dayHoursOf(DEFAULT, SATURDAY)).size).toBe(0);
  });

  it('compares weeks whatever the cut or order of their spans', () => {
    const cut: WorkWeekValue = {
      work_days: [6, 5, 4, 3, 2, 1, 0],
      work_hours: [
        { days: [1, 2, 3], start: '09:00', end: '21:00' },
        { days: [6, 0, 4, 5], start: '09:00', end: '21:00' },
      ],
    };
    expect(sameWorkWeek(cut, DEFAULT, SATURDAY)).toBe(true);
    const shorter = { ...cut, work_days: [0, 1, 2, 3, 4] };
    expect(sameWorkWeek(shorter, DEFAULT, SATURDAY)).toBe(false);
  });
});

describe('the week of a workspace', () => {
  it('[T2.4-10] follows the user while both columns are NULL', () => {
    expect(workspaceWeekOf({ work_days: null, work_hours: null }, DEFAULT)).toBeUndefined();
  });

  it('reads its own days and hours from the JSON text of SQLite', () => {
    const hours = [{ days: [4, 5, 6], start: '12:00', end: '01:00' }];
    expect(
      workspaceWeekOf(
        { work_days: JSON.stringify([4, 5, 6]), work_hours: JSON.stringify(hours) },
        DEFAULT,
      ),
    ).toEqual({ work_days: [4, 5, 6], work_hours: hours });
  });

  it('takes what it lacks from the user, and ignores a broken value', () => {
    expect(workspaceWeekOf({ work_days: [0, 1], work_hours: null }, DEFAULT)).toEqual({
      work_days: [0, 1],
      work_hours: DEFAULT.work_hours,
    });
    expect(workspaceWeekOf({ work_days: 'not json', work_hours: '[]' }, DEFAULT)).toEqual({
      work_days: DEFAULT.work_days,
      work_hours: [],
    });
  });
});
