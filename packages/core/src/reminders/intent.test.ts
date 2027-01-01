// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { CAIRO, prayerTimesAt } from '../time/prayer.js';
import type { Resolution, ResolvedValue } from '../time/resolution.js';
import type { PartOfDay, WhenPoint } from '../time/when-spec.js';
import { type ReminderIntent, reminderFromIntent } from './intent.js';
import type { ReminderClock, ReminderItem } from './rules.js';

const clock: ReminderClock = {
  zone: 'Africa/Cairo',
  brief_time: '08:00',
  prayerTimes: prayerTimesAt(CAIRO),
};
const NO_DUE: ReminderItem = { due_at: null, due_date: null, due_precision: null };
const DUE_THURSDAY: ReminderItem = {
  due_at: '2026-12-24T13:00:00.000Z',
  due_date: null,
  due_precision: 'exact',
};
const DAY_DUE: ReminderItem = { due_at: null, due_date: '2026-12-24', due_precision: 'week' };

const point = (raw: string, more: Partial<WhenPoint> = {}): WhenPoint => ({
  raw,
  anchor: 'tomorrow',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
  ...more,
});
const resolved = (value: ResolvedValue, options: ResolvedValue[] = []): Resolution => ({
  value,
  precision: value.kind === 'instant' ? 'exact' : 'day',
  rule: 'R01',
  confidence: 1,
  ambiguity:
    options.length > 0
      ? { options: options.map((option, n) => ({ key: `o${n}`, value: option })) }
      : null,
  rollover_applied: false,
  dst_shift: null,
});
const at = (
  raw: string,
  value: ResolvedValue,
  more: Partial<WhenPoint> = {},
  options: ResolvedValue[] = [],
): ReminderIntent => ({
  remind_at: { point: point(raw, more), resolution: resolved(value, options) },
  remind_before_due_min: null,
});
const before = (minutes: number): ReminderIntent => ({
  remind_at: null,
  remind_before_due_min: minutes,
});

describe('the F2.3 reminder flag → reminder.create (03-ai §5.3 rule 4, T4.3-03)', () => {
  test('no flag: no reminder', () => {
    expect(
      reminderFromIntent({ remind_at: null, remind_before_due_min: null }, DUE_THURSDAY, clock),
    ).toEqual({
      kind: 'none',
    });
  });

  test('«فكرني بكرة الساعة 5» → absolute at the resolved instant', () => {
    expect(
      reminderFromIntent(
        at('بكرة الساعة 5', { kind: 'instant', at: '2026-12-20T15:00:00.000Z' }),
        NO_DUE,
        clock,
      ),
    ).toEqual({
      kind: 'reminder',
      reminder: {
        rule: 'absolute',
        offset_min: null,
        anchor: null,
        fire_at: '2026-12-20T15:00:00.000Z',
      },
    });
  });

  test('«فكرني الخميس» (a day, no time) → absolute at brief_time that day', () => {
    const decision = reminderFromIntent(
      at('الخميس', { kind: 'date', date: '2026-12-24' }),
      NO_DUE,
      clock,
    );
    expect(decision).toMatchObject({
      reminder: { rule: 'absolute', fire_at: '2026-12-24T06:00:00.000Z' },
    });
  });

  test.each<[string, PartOfDay, string, number, string]>([
    ['بعد المغرب', 'after_maghrib', 'maghrib', 15, '2026-12-20T15:14:00.000Z'],
    ['المغرب', 'maghrib', 'maghrib', 0, '2026-12-20T14:59:00.000Z'],
    ['قبل الضهر', 'before_dhuhr', 'dhuhr', -30, '2026-12-20T09:23:00.000Z'],
  ])(
    '«فكرني بكرة %s» → prayer_anchor with the F5.6 default offset',
    (raw, part, anchor, offset, fireAt) => {
      // F2.4 resolved the day (tomorrow, 20 December) and the instant of the anchor.
      const decision = reminderFromIntent(
        at(raw, { kind: 'instant', at: fireAt }, { part_of_day: part }),
        NO_DUE,
        clock,
      );
      expect(decision).toEqual({
        kind: 'reminder',
        reminder: { rule: 'prayer_anchor', anchor, offset_min: offset, fire_at: fireAt },
      });
    },
  );

  test('the user buffer of a prayer sets the offset of «بعد X»', () => {
    const decision = reminderFromIntent(
      at('بعد العصر', { kind: 'date', date: '2026-12-20' }, { part_of_day: 'after_asr' }),
      NO_DUE,
      clock,
      { asr: 20 },
    );
    expect(decision).toMatchObject({
      reminder: { rule: 'prayer_anchor', anchor: 'asr', offset_min: 20 },
    });
  });

  test('a clock time next to a prayer is an absolute reminder («بعد العصر الساعة 4»)', () => {
    const decision = reminderFromIntent(
      at(
        'بعد العصر الساعة 4',
        { kind: 'instant', at: '2026-12-20T14:00:00.000Z' },
        {
          part_of_day: 'after_asr',
          time: { hour: 4, minute: 0, clock: '12h_spoken' },
        },
      ),
      NO_DUE,
      clock,
    );
    expect(decision).toMatchObject({
      reminder: { rule: 'absolute', fire_at: '2026-12-20T14:00:00.000Z' },
    });
  });

  test('an ambiguous time reminds at the earliest reading (F2.3 Behavior 6)', () => {
    const decision = reminderFromIntent(
      at('الساعة 7', { kind: 'instant', at: '2026-12-20T17:00:00.000Z' }, {}, [
        { kind: 'instant', at: '2026-12-20T17:00:00.000Z' },
        { kind: 'instant', at: '2026-12-20T05:00:00.000Z' },
      ]),
      NO_DUE,
      clock,
    );
    expect(decision).toMatchObject({ reminder: { fire_at: '2026-12-20T05:00:00.000Z' } });
  });

  test('a recurrence or a fuzzy time is asked about', () => {
    expect(
      reminderFromIntent(
        at('كل يوم', {
          kind: 'recurrence',
          rrule: 'FREQ=DAILY',
          start: '2026-12-20',
          time: { kind: 'day' },
          first: '2026-12-20',
        }),
        NO_DUE,
        clock,
      ),
    ).toEqual({
      kind: 'ask',
      reason: 'no_time',
    });
    expect(reminderFromIntent(at('قريب', { kind: 'fuzzy' }), NO_DUE, clock)).toEqual({
      kind: 'ask',
      reason: 'no_time',
    });
  });

  test('«فكرني قبلها بساعة» → relative_to_due 60; without a due it is asked about', () => {
    expect(reminderFromIntent(before(60), DUE_THURSDAY, clock)).toEqual({
      kind: 'reminder',
      reminder: { rule: 'relative_to_due', offset_min: 60, anchor: null, fire_at: null },
    });
    expect(reminderFromIntent(before(60), NO_DUE, clock)).toEqual({
      kind: 'ask',
      reason: 'no_due',
    });
  });

  test('bare «فكرني» (0) is at the due time, or at brief_time on a day-precision due', () => {
    expect(reminderFromIntent(before(0), DUE_THURSDAY, clock)).toMatchObject({
      reminder: { offset_min: 0 },
    });
    expect(reminderFromIntent(before(0), DAY_DUE, clock)).toMatchObject({
      reminder: { offset_min: null },
    });
  });

  test('remind_at wins over remind_before_due_min', () => {
    const intent = {
      ...at('بكرة', { kind: 'instant', at: '2026-12-20T07:00:00.000Z' }),
      remind_before_due_min: 30,
    };
    expect(reminderFromIntent(intent, DUE_THURSDAY, clock)).toMatchObject({
      reminder: { rule: 'absolute' },
    });
  });
});
