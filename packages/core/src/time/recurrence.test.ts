// SPDX-License-Identifier: AGPL-3.0-only
// `expand()`, the presets, what comes next and the split of a series (E4 F4.3 Behavior 3, T4.3-04), with the DST fixtures
// of Africa/Cairo: summer time starts on the last Friday of April at 00:00 (to 01:00) and ends on the last Thursday of
// October at 24:00 (back to 23:00).
import { describe, expect, test } from 'vitest';
import { dayOccurrenceKey } from '../items.js';
import {
  type ExpandedOccurrence,
  expand,
  type ItemSeries,
  nextOccurrenceAfter,
  occurrenceAt,
  type OccurrenceOverride,
  occurrenceKey,
  presetOf,
  presetRule,
  seriesOfItem,
  splitRule,
} from './recurrence.js';
import { formatRRule, parseRRule } from './rrule.js';
import { type LocalDate, toLocal, weekdayOf } from './zone.js';

const CAIRO = 'Africa/Cairo';
const day = (text: string): LocalDate => {
  const [year, month, date] = text.split('-').map(Number) as [number, number, number];
  return { year, month, day: date };
};
const at = (text: string) => new Date(text);
const local = (occurrence: ExpandedOccurrence) => {
  const { year, month, day: date, hour, minute } = toLocal(occurrence.start!, CAIRO);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(date)} ${pad(hour)}:${pad(minute)}`;
};
const clock = (
  rrule: string,
  start: string,
  hour: number,
  minute = 0,
  duration_ms: number | null = null,
): ItemSeries => ({
  rrule,
  start: day(start),
  time: { kind: 'clock', hour, minute },
  duration_ms,
});
const override = (
  original_start: string,
  patch: Partial<OccurrenceOverride> = {},
): OccurrenceOverride => ({
  original_start,
  new_start_at: null,
  new_end_at: null,
  cancelled: false,
  fields: {},
  materialized_item_id: null,
  deleted_at: null,
  ...patch,
});
const ALL_DAYS = { work_days: [6, 0, 1, 2, 3, 4, 5] };
const FRI_SAT_OFF = { work_days: [0, 1, 2, 3, 4] };

describe('presets', () => {
  const context = { start: day('2027-04-24'), work_week: ALL_DAYS, week_start: 6 };

  test('[F4.3-AC3] «كل يوم شغل» is every day by default and the five work days with Friday and Saturday off', () => {
    expect(presetRule({ kind: 'workdays' }, context)).toBe('FREQ=DAILY');
    const workdays = presetRule({ kind: 'workdays' }, { ...context, work_week: FRI_SAT_OFF });
    expect(workdays).toBe('FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH');
    // 9 in the morning over 14 days from Saturday 24 April 2027, across the spring change of Friday 30 April.
    const range = { from: at('2027-04-23T22:00:00Z'), to: at('2027-05-07T21:00:00Z') };
    const week = expand(clock(workdays, '2027-04-25', 9), [], range, CAIRO).occurrences;
    expect(week.map(local)).toEqual([
      '2027-04-25 09:00',
      '2027-04-26 09:00',
      '2027-04-27 09:00',
      '2027-04-28 09:00',
      '2027-04-29 09:00',
      '2027-05-02 09:00',
      '2027-05-03 09:00',
      '2027-05-04 09:00',
      '2027-05-05 09:00',
      '2027-05-06 09:00',
    ]);
    expect(week.every(({ date }) => ![5, 6].includes(weekdayOf(date)))).toBe(true);
    // Before the change 09:00 is 07:00 UTC, after it 06:00 UTC: the wall clock stays.
    expect(week[0]?.start?.toISOString()).toBe('2027-04-25T07:00:00.000Z');
    expect(week[5]?.start?.toISOString()).toBe('2027-05-02T06:00:00.000Z');
    const everyDay = expand(clock('FREQ=DAILY', '2027-04-24', 9), [], range, CAIRO).occurrences;
    expect(everyDay).toHaveLength(14);
    expect(new Set(everyDay.map(local).map((text) => text.slice(11)))).toEqual(new Set(['09:00']));
  });

  test('[F4.3] each preset writes its canonical rule, and a stored rule reads back as its preset', () => {
    const cases = [
      [{ kind: 'daily' }, 'FREQ=DAILY'],
      [{ kind: 'weekly', days: [] }, 'FREQ=WEEKLY;BYDAY=SA'],
      [{ kind: 'weekly', days: ['thu', 'sun'] }, 'FREQ=WEEKLY;BYDAY=SU,TH'],
      [{ kind: 'monthly_first' }, 'FREQ=MONTHLY;BYMONTHDAY=1'],
      [{ kind: 'monthly_last' }, 'FREQ=MONTHLY;BYMONTHDAY=-1'],
      [{ kind: 'yearly' }, 'FREQ=YEARLY;BYMONTH=4;BYMONTHDAY=24'],
      [
        { kind: 'after_completion', every: 3, unit: 'day' },
        'FREQ=DAILY;INTERVAL=3;X-DAWWEN-FROM=COMPLETION',
      ],
    ] as const;
    for (const [preset, rrule] of cases) {
      expect(presetRule(preset, context)).toBe(rrule);
      const read = presetOf(rrule, context);
      expect(read.kind).toBe(preset.kind);
    }
    expect(presetOf('FREQ=DAILY', context)).toEqual({ kind: 'daily' });
    expect(
      presetOf('FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH', { ...context, work_week: FRI_SAT_OFF }),
    ).toEqual({
      kind: 'workdays',
    });
    expect(presetOf('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;WKST=SA', context)).toEqual({
      kind: 'custom',
    });
    expect(() =>
      presetRule({ kind: 'workdays' }, { ...context, work_week: { work_days: [] } }),
    ).toThrow(RangeError);
    expect(() => presetRule({ kind: 'after_completion', every: 0, unit: 'day' }, context)).toThrow(
      RangeError,
    );
  });

  test('[F4.3] a rule from the completion is read, written and refused with BY parts or COUNT', () => {
    const rule = parseRRule('FREQ=WEEKLY;INTERVAL=2;X-DAWWEN-FROM=COMPLETION');
    expect(rule.from).toBe('completion');
    expect(formatRRule(rule)).toBe('FREQ=WEEKLY;INTERVAL=2;WKST=MO;X-DAWWEN-FROM=COMPLETION');
    expect(parseRRule('FREQ=DAILY').from).toBe('start');
    expect(() => parseRRule('FREQ=DAILY;BYDAY=MO;X-DAWWEN-FROM=COMPLETION')).toThrow(RangeError);
    expect(() => parseRRule('FREQ=DAILY;COUNT=3;X-DAWWEN-FROM=COMPLETION')).toThrow(RangeError);
    expect(() => parseRRule('FREQ=DAILY;X-DAWWEN-FROM=START')).toThrow(RangeError);
  });
});

describe('DST fixtures (Africa/Cairo)', () => {
  test('[F4.3] a time that the spring change skips moves to the first valid minute, that night only', () => {
    // 00:30 does not exist on Friday 30 April 2027: the clocks go from 00:00 to 01:00.
    const range = { from: at('2027-04-27T22:00:00Z'), to: at('2027-05-02T21:00:00Z') };
    const found = expand(clock('FREQ=DAILY', '2027-04-27', 0, 30), [], range, CAIRO).occurrences;
    expect(found.map(local)).toEqual([
      '2027-04-28 00:30',
      '2027-04-29 00:30',
      '2027-04-30 01:00',
      '2027-05-01 00:30',
      '2027-05-02 00:30',
    ]);
    expect(found.map(({ dst_shift }) => dst_shift)).toEqual([null, null, 'skipped', null, null]);
  });

  test('[F4.3] a time that the autumn change repeats happens once, at its first moment', () => {
    // 23:30 happens twice on Thursday 28 October 2027 (at 23:00+03 and 23:00+02 is 21:00Z).
    const range = { from: at('2027-10-26T00:00:00Z'), to: at('2027-10-31T00:00:00Z') };
    const found = expand(clock('FREQ=DAILY', '2027-10-26', 23, 30), [], range, CAIRO).occurrences;
    expect(found.map((one) => one.start?.toISOString())).toEqual([
      '2027-10-26T20:30:00.000Z',
      '2027-10-27T20:30:00.000Z',
      '2027-10-28T20:30:00.000Z',
      '2027-10-29T21:30:00.000Z',
      '2027-10-30T21:30:00.000Z',
    ]);
    expect(found[2]?.dst_shift).toBe('repeated');
  });

  test('[F4.3] a weekly event keeps its wall clock and its length across both changes', () => {
    const series = clock('FREQ=WEEKLY;BYDAY=TH', '2027-04-22', 18, 0, 90 * 60_000);
    const spring = expand(
      series,
      [],
      { from: at('2027-04-20T00:00:00Z'), to: at('2027-05-10T00:00:00Z') },
      CAIRO,
    );
    expect(spring.occurrences.map(local)).toEqual([
      '2027-04-22 18:00',
      '2027-04-29 18:00',
      '2027-05-06 18:00',
    ]);
    for (const occurrence of spring.occurrences) {
      expect(occurrence.end!.getTime() - occurrence.start!.getTime()).toBe(90 * 60_000);
    }
    const autumn = expand(
      series,
      [],
      { from: at('2027-10-20T00:00:00Z'), to: at('2027-11-10T00:00:00Z') },
      CAIRO,
    );
    expect(autumn.occurrences.map(local)).toEqual([
      '2027-10-21 18:00',
      '2027-10-28 18:00',
      '2027-11-04 18:00',
    ]);
  });

  test('[F4.3] a day series keeps its days, and its keys, whatever the zone', () => {
    const series: ItemSeries = {
      rrule: 'FREQ=DAILY',
      start: day('2027-04-28'),
      time: { kind: 'day' },
      duration_ms: null,
    };
    const range = { from: at('2027-04-28T00:00:00Z'), to: at('2027-05-02T00:00:00Z') };
    const keys = (zone: string) =>
      expand(series, [], range, zone).occurrences.map(({ key }) => key);
    expect(keys(CAIRO)).toContain(dayOccurrenceKey('2027-04-30'));
    expect(keys('America/New_York')).toContain(dayOccurrenceKey('2027-04-30'));
    const cairo = expand(series, [], range, CAIRO).occurrences;
    expect(cairo.every(({ start }) => start === null)).toBe(true);
    // The range ends at 02:00 on 2 May in Cairo: that day is touched too.
    expect(cairo.map(({ day: d }) => `${d.month}-${d.day}`)).toEqual([
      '4-28',
      '4-29',
      '4-30',
      '5-1',
      '5-2',
    ]);
  });
});

describe('expand', () => {
  test('[F4.3-AC8] a 365-day range renders every occurrence of a daily series from the rule and its overrides', () => {
    const series = clock('FREQ=DAILY', '2027-01-01', 8);
    const range = { from: at('2026-12-31T22:00:00Z'), to: at('2027-12-31T22:00:00Z') };
    const skipped = override('2027-03-10T06:00:00.000Z', { cancelled: true });
    const { occurrences, orphans } = expand(series, [skipped], range, CAIRO);
    expect(occurrences).toHaveLength(364);
    expect(orphans).toEqual([]);
    expect(occurrences.some(({ key }) => key === skipped.original_start)).toBe(false);
    expect(new Set(occurrences.map(({ key }) => key)).size).toBe(364);
  });

  test('[F4.3-AC9] skipping Tuesday of a weekly event leaves the other occurrences unchanged', () => {
    const series = clock('FREQ=WEEKLY;BYDAY=TU', '2027-01-05', 10, 0, 3_600_000);
    const range = { from: at('2027-01-01T00:00:00Z'), to: at('2027-02-01T00:00:00Z') };
    const before = expand(series, [], range, CAIRO).occurrences;
    const tuesday = before[1]!.key;
    const after = expand(
      series,
      [override(tuesday, { cancelled: true })],
      range,
      CAIRO,
    ).occurrences;
    expect(after.map(({ key }) => key)).toEqual(
      before.map(({ key }) => key).filter((key) => key !== tuesday),
    );
    expect(after).toEqual(before.filter(({ key }) => key !== tuesday));
    // The undo tombstones the override: Tuesday is back.
    const undone = override(tuesday, { cancelled: true, deleted_at: '2027-01-02T00:00:00.000Z' });
    expect(expand(series, [undone], range, CAIRO).occurrences).toEqual(before);
  });

  test('[F4.3] a moved occurrence is where it was moved, also into the range from outside it', () => {
    const series = clock('FREQ=WEEKLY;BYDAY=TU', '2027-01-05', 10, 0, 3_600_000);
    const key = '2027-01-12T08:00:00.000Z';
    const moved = override(key, {
      new_start_at: '2027-01-14T12:00:00.000Z',
      new_end_at: '2027-01-14T14:00:00.000Z',
      fields: { title: 'اجتماع الموردين', location: 'المخزن' },
    });
    const week = expand(
      series,
      [moved],
      { from: at('2027-01-13T00:00:00Z'), to: at('2027-01-15T00:00:00Z') },
      CAIRO,
    );
    expect(week.occurrences).toHaveLength(1);
    expect(week.occurrences[0]).toMatchObject({
      key,
      moved: true,
      start: at('2027-01-14T12:00:00Z'),
      end: at('2027-01-14T14:00:00Z'),
      day: day('2027-01-14'),
      date: day('2027-01-12'),
      fields: { title: 'اجتماع الموردين', location: 'المخزن' },
    });
    // Out of the day it was on.
    const tuesday = expand(
      series,
      [moved],
      { from: at('2027-01-11T22:00:00Z'), to: at('2027-01-12T22:00:00Z') },
      CAIRO,
    );
    expect(tuesday.occurrences).toEqual([]);
  });

  test('[F4.3] an override that the rule no longer has is listed once, with its explicit time kept', () => {
    // The series moved from 10:00 to 11:00: the 10:00 keys are stale.
    const series = clock('FREQ=WEEKLY;BYDAY=TU', '2027-01-05', 11);
    const range = { from: at('2027-01-01T00:00:00Z'), to: at('2027-02-01T00:00:00Z') };
    const stale = override('2027-01-12T08:00:00.000Z', { cancelled: true });
    const movedStale = override('2027-01-19T08:00:00.000Z', {
      new_start_at: '2027-01-20T08:00:00.000Z',
    });
    const { occurrences, orphans } = expand(series, [stale, movedStale], range, CAIRO);
    expect(orphans).toEqual([stale, movedStale]);
    // The rule's occurrences are all there, the stale skip no longer hides one.
    expect(occurrences.map(local)).toEqual([
      '2027-01-05 11:00',
      '2027-01-12 11:00',
      '2027-01-19 11:00',
      '2027-01-26 11:00',
    ]);
  });

  test('[F4.3] an occurrence that has its own row says so, through its override or the given rows', () => {
    const series = clock('FREQ=DAILY', '2027-01-01', 8);
    const range = { from: at('2027-01-01T00:00:00Z'), to: at('2027-01-03T00:00:00Z') };
    const ITEM = '0190a1b2-0000-5000-8000-000000000001';
    const OTHER = '0190a1b2-0000-5000-8000-000000000002';
    const { occurrences } = expand(
      series,
      [override('2027-01-01T06:00:00.000Z', { materialized_item_id: ITEM })],
      range,
      CAIRO,
      { materialized: [{ original_start: '2027-01-02T06:00:00Z', id: OTHER }] },
    );
    expect(occurrences.map(({ materialized_item_id }) => materialized_item_id)).toEqual([
      ITEM,
      OTHER,
    ]);
  });

  test('[F4.3] an event that started before the range and ends in it is shown; COUNT and UNTIL end a series', () => {
    const series = clock('FREQ=DAILY;COUNT=3', '2027-01-01', 23, 0, 3 * 3_600_000);
    const range = { from: at('2027-01-01T22:00:00Z'), to: at('2027-01-10T00:00:00Z') };
    expect(expand(series, [], range, CAIRO).occurrences.map(local)).toEqual([
      '2027-01-01 23:00',
      '2027-01-02 23:00',
      '2027-01-03 23:00',
    ]);
    const until = clock('FREQ=DAILY;UNTIL=20270102', '2027-01-01', 9);
    expect(expand(until, [], range, CAIRO).occurrences.map(local)).toEqual(['2027-01-02 09:00']);
    expect(() => expand(series, [], { from: range.to, to: range.from }, CAIRO)).toThrow(RangeError);
  });
});

describe('keys and items', () => {
  test('[F4.3] an occurrence is found again by its key, and a key the rule has not is none', () => {
    const series = clock('FREQ=WEEKLY;BYDAY=TU', '2027-01-05', 10);
    expect(occurrenceAt(series, '2027-01-12T08:00:00.000Z', CAIRO)?.date).toEqual(
      day('2027-01-12'),
    );
    expect(occurrenceAt(series, '2027-01-12T09:00:00.000Z', CAIRO)).toBeNull();
    expect(occurrenceAt(series, '2027-01-13T08:00:00.000Z', CAIRO)).toBeNull();
    expect(occurrenceAt(series, 'not a key', CAIRO)).toBeNull();
    const days: ItemSeries = {
      rrule: 'FREQ=DAILY',
      start: day('2027-01-01'),
      time: { kind: 'day' },
      duration_ms: null,
    };
    const found = occurrenceAt(days, dayOccurrenceKey('2027-01-04'), 'Pacific/Kiritimati');
    expect(found && occurrenceKey(found)).toBe(dayOccurrenceKey('2027-01-04'));
  });

  test('[F4.3] the series of an item starts at its event start, its due time or its due day', () => {
    const none = {
      rrule: 'FREQ=DAILY',
      due_at: null,
      due_date: null,
      start_at: null,
      end_at: null,
      all_day: false,
    };
    expect(seriesOfItem({ ...none, rrule: null }, CAIRO)).toBeNull();
    expect(seriesOfItem(none, CAIRO)).toBeNull();
    expect(seriesOfItem({ ...none, due_at: '2027-01-05T07:00:00.000Z' }, CAIRO)).toEqual({
      rrule: 'FREQ=DAILY',
      start: day('2027-01-05'),
      time: { kind: 'clock', hour: 9, minute: 0 },
      duration_ms: null,
    });
    expect(seriesOfItem({ ...none, due_date: '2027-01-05' }, CAIRO)).toEqual({
      rrule: 'FREQ=DAILY',
      start: day('2027-01-05'),
      time: { kind: 'day' },
      duration_ms: null,
    });
    expect(
      seriesOfItem(
        { ...none, start_at: '2027-01-05T16:00:00.000Z', end_at: '2027-01-05T17:30:00.000Z' },
        CAIRO,
      ),
    ).toMatchObject({ time: { kind: 'clock', hour: 18, minute: 0 }, duration_ms: 90 * 60_000 });
    expect(
      seriesOfItem(
        {
          ...none,
          all_day: true,
          start_at: '2027-01-04T22:00:00.000Z',
          end_at: '2027-01-05T22:00:00.000Z',
        },
        CAIRO,
      ),
    ).toMatchObject({ start: day('2027-01-05'), time: { kind: 'day' } });
  });
});

describe('what comes next', () => {
  const today = day('2027-01-08');

  test('[F4.3] a task completed late continues by the rule from today, not three times over', () => {
    const series = clock('FREQ=DAILY', '2027-01-01', 9);
    const next = nextOccurrenceAfter(series, '2027-01-05T07:00:00.000Z', { zone: CAIRO, today });
    expect(next?.at?.toISOString()).toBe('2027-01-08T07:00:00.000Z');
    // A weekly rule on Sundays completed on Tuesday: the next Sunday, not Tuesday + 7.
    const weekly = clock('FREQ=WEEKLY;BYDAY=SU', '2027-01-03', 9);
    const sunday = nextOccurrenceAfter(weekly, '2027-01-03T07:00:00.000Z', {
      zone: CAIRO,
      today: day('2027-01-05'),
    });
    expect(sunday?.date).toEqual(day('2027-01-10'));
  });

  test('[F4.3] completed early, the next one is the following occurrence; a skipped one is passed over', () => {
    const series = clock('FREQ=DAILY', '2027-01-01', 9);
    const skipped = override('2027-01-10T07:00:00.000Z', { cancelled: true });
    const next = nextOccurrenceAfter(series, '2027-01-09T07:00:00.000Z', {
      zone: CAIRO,
      today,
      overrides: [skipped],
    });
    expect(next?.at?.toISOString()).toBe('2027-01-11T07:00:00.000Z');
    const ended = clock('FREQ=DAILY;COUNT=2', '2027-01-07', 9);
    expect(
      nextOccurrenceAfter(ended, '2027-01-08T07:00:00.000Z', { zone: CAIRO, today }),
    ).toBeNull();
  });

  test('[F4.3] «كل 3 أيام من آخر مرة» counts from the completion day', () => {
    const series = clock('FREQ=DAILY;INTERVAL=3;X-DAWWEN-FROM=COMPLETION', '2027-01-01', 9);
    const next = nextOccurrenceAfter(series, '2027-01-01T07:00:00.000Z', { zone: CAIRO, today });
    expect(next?.at?.toISOString()).toBe('2027-01-11T07:00:00.000Z');
    const days: ItemSeries = {
      rrule: 'FREQ=MONTHLY;X-DAWWEN-FROM=COMPLETION;UNTIL=20270201',
      start: day('2027-01-01'),
      time: { kind: 'day' },
      duration_ms: null,
    };
    expect(
      nextOccurrenceAfter(days, dayOccurrenceKey('2027-01-01'), { zone: CAIRO, today }),
    ).toBeNull();
    expect(
      nextOccurrenceAfter(days, dayOccurrenceKey('2027-01-01'), {
        zone: CAIRO,
        today: day('2026-12-31'),
      })?.date,
    ).toEqual(day('2027-01-31'));
  });
});

describe('«دي والجاية»', () => {
  test('[F4.3] the old series ends the day before, and the new one starts on the split day', () => {
    const series = clock('FREQ=WEEKLY;BYDAY=TU', '2027-01-05', 10);
    expect(splitRule(series, day('2027-01-19'))).toEqual({
      before: 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270118',
      after: 'FREQ=WEEKLY;BYDAY=TU',
    });
    const range = { from: at('2027-01-01T00:00:00Z'), to: at('2027-02-01T00:00:00Z') };
    const before = expand(
      { ...series, rrule: 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20270118' },
      [],
      range,
      CAIRO,
    );
    const after = expand({ ...series, start: day('2027-01-19') }, [], range, CAIRO);
    expect([...before.occurrences, ...after.occurrences].map(({ key }) => key)).toEqual(
      expand(series, [], range, CAIRO).occurrences.map(({ key }) => key),
    );
  });

  test('[F4.3] a COUNT is shared between both parts, and a split at the first occurrence is the whole series', () => {
    const series = clock('FREQ=DAILY;COUNT=10', '2027-01-01', 9);
    expect(splitRule(series, day('2027-01-04'))).toEqual({
      before: 'FREQ=DAILY;COUNT=3',
      after: 'FREQ=DAILY;COUNT=7',
    });
    expect(splitRule(series, day('2027-01-01'))).toEqual({
      before: null,
      after: 'FREQ=DAILY;COUNT=10',
    });
    expect(() => splitRule(series, day('2027-02-01'))).toThrow(RangeError);
  });
});
