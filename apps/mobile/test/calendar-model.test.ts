// SPDX-License-Identifier: AGPL-3.0-only
// The arithmetic of the calendar view (E4 F4.5 Behavior 4, T4.5-09) on rows alone: the days of each view for each week
// start, days off, entries from items (events, series, scheduled tasks, dues), days cut in Africa/Cairo across summer
// time, overlaps side by side, the "+N" of a month cell, and what a move writes.
import { nextOccurrences } from '@dawwen/core';
import type { Day } from '@dawwen/i18n';
import type { Weekday } from '@dawwen/ui';
import {
  allDayOf,
  type CalendarEntry,
  type CalendarItemRow,
  calendarQueryParams,
  daysOfView,
  entriesOfDay,
  entriesOfItems,
  expandWith,
  isDayOff,
  monthCell,
  movePatch,
  segmentsOfDay,
  stepAnchor,
} from '../src/calendar/model';
import { moveOfKey } from '../src/calendar/calendar-view';

const CAIRO = 'Africa/Cairo';
const expand = expandWith(nextOccurrences);
/** Saturday to Thursday: Friday off (the D-097 default is every day; this is an owner's override). */
const FRIDAY_OFF = [0, 1, 2, 3, 4, 6];
/** AC 3: Friday and Saturday off. */
const FRI_SAT_OFF = [0, 1, 2, 3, 4];

const row = (fields: Partial<CalendarItemRow> & { id: string }): CalendarItemRow => ({
  workspace_id: 'w1',
  type: 'task',
  title: fields.id,
  status: 'todo',
  due_at: null,
  due_date: null,
  due_precision: null,
  start_at: null,
  end_at: null,
  all_day: 0,
  rrule: null,
  scheduled_for: null,
  ...fields,
});

/** An instant of a wall-clock time in Cairo in winter (UTC+2). */
const winter = (wall: string) => new Date(`${wall}:00+02:00`).toISOString();
const summer = (wall: string) => new Date(`${wall}:00+03:00`).toISOString();

describe('the days of a view', () => {
  test.each<[Weekday, Day, Day]>([
    [6, '2027-01-02', '2027-01-08'],
    [0, '2027-01-03', '2027-01-09'],
    [1, '2027-01-04', '2027-01-10'],
  ])('a week with week start %i runs from %s to %s', (weekStart, first, last) => {
    const days = daysOfView('week', '2027-01-06', weekStart);
    expect(days).toHaveLength(7);
    expect(days[0]).toBe(first);
    expect(days.at(-1)).toBe(last);
  });

  test('a day, three days, and a month of six whole weeks from the week start', () => {
    expect(daysOfView('day', '2027-01-06', 6)).toEqual(['2027-01-06']);
    expect(daysOfView('three_days', '2027-01-31', 6)).toEqual([
      '2027-01-31',
      '2027-02-01',
      '2027-02-02',
    ]);
    const month = daysOfView('month', '2027-01-20', 6);
    expect(month).toHaveLength(42);
    // January 2027 starts on a Friday; the Saturday before it opens the grid.
    expect(month[0]).toBe('2026-12-26');
    expect(month).toContain('2027-01-31');
    expect(daysOfView('month', '2027-01-20', 0)[0]).toBe('2026-12-27');
  });

  test('previous and next pages', () => {
    expect(stepAnchor('day', '2027-01-06', 1)).toBe('2027-01-07');
    expect(stepAnchor('three_days', '2027-01-06', -1)).toBe('2027-01-03');
    expect(stepAnchor('week', '2027-01-06', 1)).toBe('2027-01-13');
    expect(stepAnchor('month', '2027-01-31', 1)).toBe('2027-02-28');
  });

  test('[F4.5-AC3] with Friday and Saturday off, only those two days of the week are off', () => {
    const days = daysOfView('week', '2027-01-06', 6);
    expect(days.filter((day) => isDayOff(day, FRI_SAT_OFF))).toEqual(['2027-01-02', '2027-01-08']);
    expect(days.filter((day) => isDayOff(day, FRIDAY_OFF))).toEqual(['2027-01-08']);
    expect(days.filter((day) => isDayOff(day, [0, 1, 2, 3, 4, 5, 6]))).toEqual([]);
  });

  test('the query reads the whole days of the range in the zone', () => {
    const params = calendarQueryParams('w1', { first: '2027-01-02', last: '2027-01-08' }, CAIRO);
    expect(params).toEqual([
      'w1',
      'w1',
      '2027-01-02',
      '2027-01-08',
      '2027-01-02',
      '2027-01-08',
      '2027-01-01T22:00:00.000Z',
      '2027-01-08T22:00:00.000Z',
      '2027-01-08T22:00:00.000Z',
      '2027-01-01T22:00:00.000Z',
    ]);
    expect(
      calendarQueryParams(null, { first: '2027-01-02', last: '2027-01-02' }, CAIRO)[0],
    ).toBeNull();
  });
});

describe('entries from items', () => {
  const week = { first: '2027-01-02' as Day, last: '2027-01-08' as Day };

  test('events, scheduled tasks and dues each get their place; cancelled and fuzzy ones none', () => {
    const entries = entriesOfItems(
      [
        row({
          id: 'meeting',
          type: 'event',
          status: null,
          start_at: winter('2027-01-03T10:00'),
          end_at: winter('2027-01-03T11:30'),
        }),
        row({
          id: 'trip',
          type: 'event',
          status: null,
          all_day: 1,
          start_at: winter('2027-01-05T00:00'),
          end_at: winter('2027-01-07T00:00'),
        }),
        row({ id: 'stock', scheduled_for: '2027-01-04' }),
        row({ id: 'invoice', due_precision: 'exact', due_at: winter('2027-01-06T15:00') }),
        row({ id: 'report', due_precision: 'week', due_date: '2027-01-07' }),
        row({ id: 'gone', status: 'cancelled', scheduled_for: '2027-01-04' }),
        row({ id: 'soon', due_precision: 'fuzzy', due_date: '2027-01-04' }),
        row({ id: 'later', scheduled_for: '2027-02-01' }),
        row({ id: 'done', status: 'done', scheduled_for: '2027-01-04' }),
      ],
      week,
      CAIRO,
      expand,
    );
    const byKey = new Map(entries.map((entry) => [entry.key, entry]));
    expect([...byKey.keys()].sort()).toEqual(
      [
        'due:invoice',
        'due:report',
        'event:meeting',
        'event:trip',
        'task:done',
        'task:stock',
      ].sort(),
    );
    expect(byKey.get('event:meeting')).toMatchObject({ kind: 'event', movable: 'time' });
    expect(byKey.get('event:trip')).toMatchObject({
      day: '2027-01-05',
      lastDay: '2027-01-06',
      movable: 'day',
    });
    expect(byKey.get('task:stock')).toMatchObject({
      kind: 'task',
      day: '2027-01-04',
      movable: 'day',
    });
    expect(byKey.get('due:invoice')).toMatchObject({ kind: 'deadline', movable: 'none' });
    // Edge cases: a week due stands in the all-day lane of its day, labelled "آخر الأسبوع".
    expect(byKey.get('due:report')).toMatchObject({ day: '2027-01-07', dueLabel: 'week_end' });
    expect(byKey.get('task:done')?.isDone).toBe(true);
  });

  test('a recurring event shows each occurrence of the range at its clock time, and does not move here', () => {
    const entries = entriesOfItems(
      [
        row({
          id: 'standup',
          type: 'event',
          status: null,
          rrule: 'FREQ=WEEKLY;BYDAY=SU,TU',
          start_at: winter('2026-12-01T09:00'),
          end_at: winter('2026-12-01T09:15'),
        }),
      ],
      week,
      CAIRO,
      expand,
    );
    expect(entries.map((entry) => entry.start?.toISOString())).toEqual([
      winter('2027-01-03T09:00'),
      winter('2027-01-05T09:00'),
    ]);
    expect(entries.every((entry) => entry.movable === 'none')).toBe(true);
    expect(new Set(entries.map((entry) => entry.key)).size).toBe(2);
  });

  test('a series keeps its clock time across the change to summer time in Cairo', () => {
    const entries = entriesOfItems(
      [
        row({
          id: 'gym',
          type: 'event',
          status: null,
          rrule: 'FREQ=DAILY',
          start_at: winter('2027-04-20T07:00'),
          end_at: winter('2027-04-20T08:00'),
        }),
      ],
      { first: '2027-04-29', last: '2027-05-01' },
      CAIRO,
      expand,
    );
    expect(entries.map((entry) => entry.start?.toISOString())).toEqual([
      winter('2027-04-29T07:00'),
      summer('2027-04-30T07:00'),
      summer('2027-05-01T07:00'),
    ]);
  });

  test('a rule that does not parse shows the event once', () => {
    const entries = entriesOfItems(
      [
        row({
          id: 'odd',
          type: 'event',
          status: null,
          rrule: 'NOT A RULE',
          start_at: winter('2027-01-03T10:00'),
          end_at: winter('2027-01-03T11:00'),
        }),
      ],
      week,
      CAIRO,
      expand,
    );
    expect(entries).toHaveLength(1);
  });
});

describe('a day in Africa/Cairo', () => {
  const timed = (key: string, start: string, end: string): CalendarEntry => ({
    key,
    itemId: key,
    kind: 'event',
    title: key,
    start: new Date(start),
    end: new Date(end),
    movable: 'time',
    dates: { scheduled_for: null, start_at: start, end_at: end },
  });

  test('an event over midnight shows in both days, cut at midnight', () => {
    const late = timed('late', winter('2027-01-03T22:00'), winter('2027-01-04T02:00'));
    const [first] = segmentsOfDay([late], '2027-01-03', CAIRO);
    const [second] = segmentsOfDay([late], '2027-01-04', CAIRO);
    expect(first).toMatchObject({ start: 22 * 60, end: 24 * 60, isContinued: true });
    expect(second).toMatchObject({ start: 0, end: 2 * 60, isContinued: true });
    expect(segmentsOfDay([late], '2027-01-05', CAIRO)).toEqual([]);
  });

  test('on the night the clocks go forward, a block stands at the wall-clock time it shows', () => {
    // 30 April 2027: at 00:00 the clocks jump to 01:00, so the day has 23 hours.
    const early = timed('early', summer('2027-04-30T01:30'), summer('2027-04-30T02:30'));
    expect(segmentsOfDay([early], '2027-04-30', CAIRO)[0]).toMatchObject({ start: 90, end: 150 });
    // The night before ends at its last minute, not an hour later.
    const overnight = timed('overnight', winter('2027-04-29T23:00'), summer('2027-04-30T02:00'));
    expect(segmentsOfDay([overnight], '2027-04-29', CAIRO)[0]).toMatchObject({
      start: 23 * 60,
      end: 24 * 60,
    });
    expect(segmentsOfDay([overnight], '2027-04-30', CAIRO)[0]).toMatchObject({
      start: 0,
      end: 120,
    });
  });

  test('on the night the clocks go back, the repeated hour never puts an end before its start', () => {
    // 28 October 2027: at 24:00 the clocks go back to 23:00, so 23:00–24:00 happens twice.
    const repeated = timed(
      'repeated',
      summer('2027-10-28T23:30'),
      new Date(new Date(summer('2027-10-28T23:30')).getTime() + 45 * 60_000).toISOString(),
    );
    const [segment] = segmentsOfDay([repeated], '2027-10-28', CAIRO);
    expect(segment?.start).toBe(23 * 60 + 30);
    expect(segment?.end).toBeGreaterThanOrEqual(segment?.start ?? 0);
  });

  test('overlapping blocks stand side by side; the next free one takes the whole width again', () => {
    const segments = segmentsOfDay(
      [
        timed('a', winter('2027-01-03T09:00'), winter('2027-01-03T10:00')),
        timed('b', winter('2027-01-03T09:30'), winter('2027-01-03T11:00')),
        timed('c', winter('2027-01-03T10:00'), winter('2027-01-03T10:30')),
        timed('d', winter('2027-01-03T12:00'), winter('2027-01-03T13:00')),
      ],
      '2027-01-03',
      CAIRO,
    );
    const of = (key: string) => segments.find((segment) => segment.entry.key === key);
    expect(of('a')).toMatchObject({ lane: 0, lanes: 2 });
    expect(of('b')).toMatchObject({ lane: 1, lanes: 2 });
    expect(of('c')).toMatchObject({ lane: 0, lanes: 2 });
    expect(of('d')).toMatchObject({ lane: 0, lanes: 1 });
  });

  test('the all-day lane and the order of a day', () => {
    const span: CalendarEntry = {
      key: 'span',
      kind: 'external',
      title: 'Conference',
      day: '2027-01-03',
      lastDay: '2027-01-05',
      movable: 'none',
    };
    const meeting = timed('m', winter('2027-01-04T09:00'), winter('2027-01-04T10:00'));
    expect(allDayOf([span], '2027-01-04')).toEqual([span]);
    expect(allDayOf([span], '2027-01-06')).toEqual([]);
    expect(entriesOfDay([meeting, span], '2027-01-04', CAIRO).map((entry) => entry.key)).toEqual([
      'span',
      'm',
    ]);
  });

  test('a month cell lists three, or two and "+N"', () => {
    const many = Array.from({ length: 7 }, (_, index) => ({ key: `k${index}` }) as CalendarEntry);
    expect(monthCell(many.slice(0, 3))).toEqual({ shown: many.slice(0, 3), more: 0 });
    expect(monthCell(many)).toEqual({ shown: many.slice(0, 2), more: 5 });
    // Ten thousand entries still give a cell of three lines.
    expect(monthCell(Array.from({ length: 10_000 }, () => many[0]!)).shown).toHaveLength(2);
  });
});

describe('moves', () => {
  const task: CalendarEntry = {
    key: 'task:t',
    itemId: 't',
    kind: 'task',
    title: 't',
    day: '2027-01-07',
    movable: 'day',
    dates: { scheduled_for: '2027-01-07', start_at: null, end_at: null },
  };
  const event: CalendarEntry = {
    key: 'event:e',
    itemId: 'e',
    kind: 'event',
    title: 'e',
    start: new Date(winter('2027-04-29T09:00')),
    end: new Date(winter('2027-04-29T10:00')),
    movable: 'time',
    dates: {
      scheduled_for: null,
      start_at: winter('2027-04-29T09:00'),
      end_at: winter('2027-04-29T10:00'),
    },
  };

  test('[F4.5-AC4] a task dragged from Thursday to Sunday gets that Sunday, and the undo gives Thursday back', () => {
    const planned = movePatch(task, { days: -4, minutes: 0 }, CAIRO);
    expect(planned).toEqual({
      itemId: 't',
      patch: { scheduled_for: '2027-01-03' },
      undo: { scheduled_for: '2027-01-07' },
      day: '2027-01-03',
    });
    // Minutes and a resize mean nothing for a task.
    expect(movePatch(task, { days: 0, minutes: 30 }, CAIRO)).toBeUndefined();
    expect(movePatch(task, { days: 1, minutes: 0, isResize: true }, CAIRO)).toBeUndefined();
  });

  test('an event keeps its wall-clock time when it moves into summer time, and moves in quarter hours', () => {
    const planned = movePatch(event, { days: 1, minutes: 15 }, CAIRO);
    expect(planned?.patch).toEqual({
      start_at: summer('2027-04-30T09:15'),
      end_at: summer('2027-04-30T10:15'),
    });
    expect(planned?.undo).toEqual({
      start_at: winter('2027-04-29T09:00'),
      end_at: winter('2027-04-29T10:00'),
    });
    expect(planned?.day).toBe('2027-04-30');
    // Past midnight, the next day.
    expect(movePatch(event, { days: 0, minutes: 15 * 60 + 30 }, CAIRO)?.day).toBe('2027-04-30');
  });

  test('a resize moves only the end and never leaves less than a quarter hour', () => {
    expect(movePatch(event, { days: 0, minutes: 30, isResize: true }, CAIRO)).toEqual({
      itemId: 'e',
      patch: { end_at: winter('2027-04-29T10:30') },
      undo: { end_at: winter('2027-04-29T10:00') },
      day: '2027-04-29',
    });
    expect(movePatch(event, { days: 0, minutes: -120, isResize: true }, CAIRO)?.patch.end_at).toBe(
      winter('2027-04-29T09:15'),
    );
  });

  test('what does not move: a deadline, a series occurrence, another calendar, and a move of nothing', () => {
    expect(
      movePatch({ ...event, movable: 'none' }, { days: 1, minutes: 0 }, CAIRO),
    ).toBeUndefined();
    expect(
      movePatch({ ...event, itemId: undefined } as CalendarEntry, { days: 1, minutes: 0 }, CAIRO),
    ).toBeUndefined();
    expect(movePatch(event, { days: 0, minutes: 0 }, CAIRO)).toBeUndefined();
    // An all-day event moves by days only.
    expect(
      movePatch({ ...event, movable: 'day' }, { days: 1, minutes: 45 }, CAIRO)?.patch.start_at,
    ).toBe(summer('2027-04-30T09:00'));
  });

  test('[F4.5-AC5] keys follow the screen: → is a day later in English and a day earlier in Arabic', () => {
    const key = (name: string, shiftKey = false) => ({
      key: name,
      shiftKey,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
    });
    expect(moveOfKey(key('ArrowRight'), 'day', 'ltr')).toEqual({ days: 1, minutes: 0 });
    expect(moveOfKey(key('ArrowRight'), 'day', 'rtl')).toEqual({ days: -1, minutes: 0 });
    expect(moveOfKey(key('ArrowLeft'), 'day', 'rtl')).toEqual({ days: 1, minutes: 0 });
    expect(moveOfKey(key('ArrowDown'), 'day', 'ltr')).toBeUndefined();
    expect(moveOfKey(key('ArrowDown'), 'time', 'ltr')).toEqual({ days: 0, minutes: 15 });
    expect(moveOfKey(key('ArrowDown', true), 'time', 'ltr')).toEqual({
      days: 0,
      minutes: 15,
      isResize: true,
    });
    expect(moveOfKey(key('ArrowUp', true), 'time', 'rtl')).toEqual({
      days: 0,
      minutes: -15,
      isResize: true,
    });
    expect(moveOfKey(key('ArrowRight'), 'none', 'ltr')).toBeUndefined();
    expect(moveOfKey({ ...key('ArrowRight'), altKey: true }, 'day', 'ltr')).toBeUndefined();
  });
});
