// SPDX-License-Identifier: AGPL-3.0-only
// The quick chips of the date editor (T2.4-11): each one is the resolver's answer for its phrase.
// Prayer times are the real ones for Cairo (see parts-of-day.test.ts): 2027-01-09 Fajr 05:20 · Dhuhr 12:02.
import { describe, expect, test } from 'vitest';
import { umAlQura } from '../calendar/hijri.js';
import { calendarProvider } from '../calendar/provider.js';
import { resolveContext, type ResolveContextInput } from './context.js';
import { CAIRO, prayerTimesAt } from './prayer.js';
import {
  pickedWhenOf,
  QUICK_DATE_KEYS,
  type QuickDate,
  quickDates,
  quickDateSpec,
} from './quick-dates.js';
import { resolveEgyptianExpression } from './resolve.js';
import { whenSpecIssues } from './when-spec.js';
import type { LocalDate } from './zone.js';

const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({
    now: new Date(now),
    prayer_times: prayerTimesAt(CAIRO),
    hijri: umAlQura,
    calendar: calendarProvider(),
    ...fields,
  });

const byKey = (chips: QuickDate[]) => Object.fromEntries(chips.map((chip) => [chip.key, chip]));

describe('quickDates', () => {
  test('all five at Saturday 2027-01-09 10:00 Cairo (the days the ui gallery shows)', () => {
    const chips = quickDates(context('2027-01-09T08:00:00Z'));
    expect(chips.map(({ key, picked }) => [key, picked.day, picked.time])).toEqual([
      ['tomorrow', '2027-01-10', null],
      ['after_dhuhr', '2027-01-09', '12:32'],
      ['week_end', '2027-01-15', null],
      ['next_week', '2027-01-22', null],
      ['after_eid', '2027-03-12', null],
    ]);
  });

  test('chips collide: on Thursday «بكرة» and «آخر الأسبوع» are the same Friday', () => {
    const chips = byKey(quickDates(context('2027-01-14T08:00:00Z')));
    expect(chips['tomorrow']?.picked).toEqual({ day: '2027-01-15', time: null });
    expect(chips['week_end']?.picked).toEqual({ day: '2027-01-15', time: null });
    // Same day, different meaning: the editor must keep which chip was pressed (T2.4-11).
    expect(chips['tomorrow']?.resolution.precision).toBe('day');
    expect(chips['week_end']?.resolution.precision).toBe('week');
  });

  test('chips collide: on the last day of Eid al-Fitr 1448 three chips are Friday 2027-03-12', () => {
    // Thursday 2027-03-11, 10:00 Cairo; Eid al-Fitr runs 03-09…03-11 (core/calendar).
    const chips = byKey(quickDates(context('2027-03-11T08:00:00Z')));
    for (const key of ['tomorrow', 'week_end', 'after_eid']) {
      expect(chips[key]?.picked).toEqual({ day: '2027-03-12', time: null });
    }
  });

  test('every chip is a valid WhenSpec v1', () => {
    for (const key of QUICK_DATE_KEYS) expect(whenSpecIssues(quickDateSpec(key))).toEqual([]);
  });

  test('[F2.4-AC4] «بعد الضهر» on Saturday 2027-01-09 at 10:00 is 12:32 local, Dhuhr + 30', () => {
    // Cairo is +02 in January.
    const chips = byKey(quickDates(context('2027-01-09T08:00:00Z')));
    expect(chips['after_dhuhr']?.picked).toEqual({ day: '2027-01-09', time: '12:32' });
    expect(chips['after_dhuhr']?.resolution.rule).toBe('R02');
  });

  test('«بعد الضهر» after it has passed is tomorrow', () => {
    const chips = byKey(quickDates(context('2027-01-09T13:00:00Z')));
    expect(chips['after_dhuhr']?.picked.day).toBe('2027-01-10');
  });

  test('[F2.4-AC2] «آخر الأسبوع» said on Sunday is that Friday with default settings (D-097)', () => {
    const chips = byKey(quickDates(context('2027-01-10T08:00:00Z')));
    expect(chips['week_end']?.picked).toEqual({ day: '2027-01-15', time: null });
    expect(chips['week_end']?.resolution.precision).toBe('week');
  });

  test('[F2.4-AC11] «الأسبوع الجاي» said on Tuesday is next week’s Friday (D-098)', () => {
    const chips = byKey(quickDates(context('2027-01-12T08:00:00Z')));
    expect(chips['next_week']?.picked).toEqual({ day: '2027-01-22', time: null });
  });

  test('the week follows time_prefs.week_start: a Monday week ends on Sunday', () => {
    const chips = byKey(
      quickDates(context('2027-01-12T08:00:00Z', { time_prefs: { week_start: 1 } })),
    );
    expect(chips['week_end']?.picked.day).toBe('2027-01-17');
  });

  test('[F2.4-AC5] «بكرة» before Fajr is the calendar date of the moment (D-037)', () => {
    // 2027-01-09 03:00 local, Fajr 05:20.
    const chips = byKey(quickDates(context('2027-01-09T01:00:00Z')));
    expect(chips['tomorrow']?.picked).toEqual({ day: '2027-01-09', time: null });
    expect(chips['tomorrow']?.resolution.rollover_applied).toBe(true);
  });

  test('«بعد العيد» is the day after the next Eid, as R16 resolves it', () => {
    const ctx = context('2027-01-09T08:00:00Z');
    const chips = byKey(quickDates(ctx));
    const direct = resolveEgyptianExpression(quickDateSpec('after_eid'), ctx);
    expect(direct.ok).toBe(true);
    if (!direct.ok) return;
    expect(chips['after_eid']?.resolution).toEqual(direct.resolution);
    // Eid al-Fitr 1448 starts 2027-03-09 (core/calendar); the chip is the day after it ends.
    expect(chips['after_eid']?.picked.day).toBe('2027-03-12');
  });

  test('keeps the order asked for and leaves out a chip that does not resolve', () => {
    const noTable = { toHijri: (date: LocalDate) => umAlQura.toHijri(date), fromHijri: () => null };
    const keys = ['week_end', 'after_eid', 'tomorrow'] as const;
    const chips = quickDates(
      context('2027-01-09T08:00:00Z', {
        hijri: noTable,
        calendar: { days: () => [] },
      }),
      keys,
    );
    expect(chips.map(({ key }) => key)).toEqual(['week_end', 'tomorrow']);
  });

  test('quickDateSpec gives a copy', () => {
    const spec = quickDateSpec('tomorrow');
    spec.raw = 'changed';
    expect(quickDateSpec('tomorrow').raw).toBe('بكرة');
  });
});

describe('pickedWhenOf', () => {
  test('an instant is its day and time in the zone, across midnight', () => {
    expect(pickedWhenOf({ kind: 'instant', at: '2027-01-09T22:30:00Z' }, 'Africa/Cairo')).toEqual({
      day: '2027-01-10',
      time: '00:30',
    });
  });

  test('summer time: +03 in July', () => {
    expect(pickedWhenOf({ kind: 'instant', at: '2027-07-15T10:00:00Z' }, 'Africa/Cairo')).toEqual({
      day: '2027-07-15',
      time: '13:00',
    });
  });

  test('a date is a day without a time; a range of days its first day', () => {
    expect(pickedWhenOf({ kind: 'date', date: '2027-01-15' }, 'Africa/Cairo')).toEqual({
      day: '2027-01-15',
      time: null,
    });
    expect(
      pickedWhenOf({ kind: 'range', start: '2027-01-10', end: '2027-01-14' }, 'Africa/Cairo'),
    ).toEqual({ day: '2027-01-10', time: null });
  });

  test('a range of instants starts at its first instant', () => {
    expect(
      pickedWhenOf(
        { kind: 'range', start: '2027-01-10T07:00:00Z', end: '2027-01-10T09:00:00Z' },
        'Africa/Cairo',
      ),
    ).toEqual({ day: '2027-01-10', time: '09:00' });
  });

  test('a recurrence or a fuzzy value has no single day', () => {
    expect(
      pickedWhenOf(
        {
          kind: 'recurrence',
          rrule: 'FREQ=WEEKLY',
          start: '2027-01-10',
          time: { kind: 'day' },
          first: '2027-01-10',
        },
        'Africa/Cairo',
      ),
    ).toBeNull();
    expect(pickedWhenOf({ kind: 'fuzzy' }, 'Africa/Cairo')).toBeNull();
  });
});
