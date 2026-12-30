// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  type CalendarProvider,
  type HijriCalendar,
  resolveContext,
  type ResolveContextInput,
} from './context.js';
import { resolveEgyptianExpression } from './resolve.js';
import type { WhenSpec } from './when-spec.js';

/** The resolver's collaborators are injected; these fail loudly when a rule that should not need them calls them. */
const unused = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const hijri: HijriCalendar = { toHijri: unused('toHijri'), fromHijri: unused('fromHijri') };
const calendar: CalendarProvider = { days: unused('calendar') };
const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({
    now: new Date(now),
    prayer_times: unused('prayer_times'),
    hijri,
    calendar,
    ...fields,
  });

const spec = (fields: Partial<WhenSpec>): WhenSpec => ({
  raw: 'x',
  anchor: 'none',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});
const fromNow = (raw: string, fields: Partial<NonNullable<WhenSpec['offset']>>) =>
  spec({
    raw,
    anchor: 'now',
    offset: { minutes: 0, hours: 0, days: 0, weeks: 0, months: 0, ...fields },
  });
const SATURDAY = 6;
const FRIDAY = 5;

describe('the context (F2.4 Behavior 1)', () => {
  test('[F2.4-AC11] defaults: Cairo, a Saturday week, Fajr rollover, every day a workday from 09:00 to 21:00', () => {
    const ctx = context('2027-01-10T10:00:00+02:00');
    expect(ctx.zone).toBe('Africa/Cairo');
    expect(ctx.time_prefs).toMatchObject({ week_start: SATURDAY, day_rollover: 'fajr' });
    expect(ctx.work_week).toEqual({
      work_days: [6, 0, 1, 2, 3, 4, 5],
      work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '21:00' }],
      weekend_days: [],
      last_work_day: FRIDAY,
    });
  });

  test('a workspace override of the work week wins (D-097)', () => {
    const ctx = context('2027-01-10T10:00:00+02:00', {
      workspace: {
        work_days: [0, 1, 2, 3, 4],
        work_hours: [{ days: [0, 1, 2, 3, 4], start: '10:00', end: '18:00' }],
      },
    });
    expect(ctx.work_week).toMatchObject({
      work_days: [0, 1, 2, 3, 4],
      weekend_days: [6, 5],
      last_work_day: 4,
    });
    expect(ctx.time_prefs.work_days).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  test('stored settings are read with their defaults, and a week start other than Saturday is kept', () => {
    const ctx = context('2027-01-10T10:00:00+02:00', {
      time_prefs: { week_start: 0, day_rollover: 'midnight' },
    });
    expect(ctx.time_prefs).toMatchObject({
      week_start: 0,
      day_rollover: 'midnight',
      bare_hour_policy: 'waking_window',
    });
    expect(ctx.work_week.work_days).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(
      context('2027-01-10T10:00:00+02:00', { time_prefs: { week_start: 9 } }).time_prefs.week_start,
    ).toBe(SATURDAY);
  });

  test('an unknown zone or an invalid now is refused', () => {
    expect(() => context('2027-01-10T10:00:00+02:00', { zone: 'Cairo' })).toThrow(RangeError);
    expect(() => context('not a date')).toThrow(RangeError);
    expect(context('2027-01-10T10:00:00+02:00', { zone: null }).zone).toBe('Africa/Cairo');
    expect(context('2027-01-10T10:00:00+02:00', { zone: 'Asia/Dubai' }).zone).toBe('Asia/Dubai');
  });
});

describe('R04 durations from now', () => {
  const ok = (result: ReturnType<typeof resolveEgyptianExpression>) => {
    if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
    return result.resolution;
  };

  test('«كمان ساعتين» is two hours later, precision exact', () => {
    const ctx = context('2027-01-10T10:00:00+02:00');
    expect(ok(resolveEgyptianExpression(fromNow('كمان ساعتين', { hours: 2 }), ctx))).toEqual({
      value: { kind: 'instant', at: '2027-01-10T10:00:00.000Z' },
      precision: 'exact',
      rule: 'R04',
      confidence: 1,
      ambiguity: null,
      rollover_applied: false,
      dst_shift: null,
    });
    const half = ok(resolveEgyptianExpression(fromNow('بعد نص ساعة', { minutes: 30 }), ctx));
    expect(half.value).toEqual({ kind: 'instant', at: '2027-01-10T08:30:00.000Z' });
  });

  test('hours are elapsed time across the spring change: 23:30 + 2 h is 02:30 summer time', () => {
    const ctx = context('2026-04-23T23:30:00+02:00');
    const { value } = ok(resolveEgyptianExpression(fromNow('كمان ساعتين', { hours: 2 }), ctx));
    expect(value).toEqual({ kind: 'instant', at: '2026-04-23T23:30:00.000Z' });
    expect(new Date('2026-04-23T23:30:00Z')).toEqual(new Date('2026-04-24T02:30:00+03:00'));
  });

  test('hours are elapsed time across the autumn change: 22:30 + 2 h is 23:30 winter time', () => {
    const ctx = context('2026-10-29T22:30:00+03:00');
    const { value } = ok(resolveEgyptianExpression(fromNow('كمان ساعتين', { hours: 2 }), ctx));
    expect(value).toEqual({ kind: 'instant', at: '2026-10-29T21:30:00.000Z' });
  });

  test('days keep the wall-clock time across a clock change', () => {
    const ctx = context('2026-04-23T10:00:00+02:00');
    const { value, dst_shift } = ok(
      resolveEgyptianExpression(fromNow('بعد يومين', { days: 2 }), ctx),
    );
    expect(value).toEqual({ kind: 'instant', at: '2026-04-25T07:00:00.000Z' });
    expect(dst_shift).toBeNull();
  });

  test('a day offset into the spring gap moves to 01:00 and says so', () => {
    const ctx = context('2026-04-22T00:30:00+02:00');
    const resolution = ok(resolveEgyptianExpression(fromNow('بعد يومين', { days: 2 }), ctx));
    expect(resolution.value).toEqual({ kind: 'instant', at: '2026-04-23T22:00:00.000Z' });
    expect(resolution.dst_shift).toBe('skipped');
  });

  test('a day offset into the repeated autumn hour takes the first one', () => {
    const ctx = context('2026-10-28T23:30:00+03:00');
    const resolution = ok(resolveEgyptianExpression(fromNow('بكرة الساعة دي', { days: 1 }), ctx));
    expect(resolution.value).toEqual({ kind: 'instant', at: '2026-10-29T20:30:00.000Z' });
    expect(resolution.dst_shift).toBe('repeated');
  });

  test('weeks, months and the end of a short month', () => {
    const ctx = context('2027-01-31T10:00:00+02:00');
    expect(ok(resolveEgyptianExpression(fromNow('بعد شهر', { months: 1 }), ctx)).value).toEqual({
      kind: 'instant',
      at: '2027-02-28T08:00:00.000Z',
    });
    expect(ok(resolveEgyptianExpression(fromNow('بعد أسبوع', { weeks: 1 }), ctx)).value).toEqual({
      kind: 'instant',
      at: '2027-02-07T08:00:00.000Z',
    });
    expect(ok(resolveEgyptianExpression(fromNow('من أسبوعين', { weeks: -2 }), ctx)).value).toEqual({
      kind: 'instant',
      at: '2027-01-17T08:00:00.000Z',
    });
  });

  test('seconds of now are kept, and «دلوقتي» is now', () => {
    const ctx = context('2027-01-10T10:00:42.500+02:00');
    expect(ok(resolveEgyptianExpression(fromNow('بعد يوم', { days: 1 }), ctx)).value).toEqual({
      kind: 'instant',
      at: '2027-01-11T08:00:42.500Z',
    });
    expect(
      ok(resolveEgyptianExpression(spec({ raw: 'دلوقتي', anchor: 'now' }), ctx)).value,
    ).toEqual({
      kind: 'instant',
      at: '2027-01-10T08:00:42.500Z',
    });
  });

  test('the zone of the context is used, not the zone of the process', () => {
    const ctx = context('2027-01-10T10:00:00+04:00', { zone: 'Asia/Dubai' });
    expect(ok(resolveEgyptianExpression(fromNow('بعد يوم', { days: 1 }), ctx)).value).toEqual({
      kind: 'instant',
      at: '2027-01-11T06:00:00.000Z',
    });
  });
});

describe('what the skeleton refuses', () => {
  const ctx = context('2027-01-10T10:00:00+02:00');

  test('something that is not a WhenSpec', () => {
    expect(resolveEgyptianExpression({ raw: 'بكرة' }, ctx)).toEqual({
      ok: false,
      reason: 'invalid',
      issues: ['schema'],
    });
    expect(resolveEgyptianExpression(null, ctx)).toEqual({
      ok: false,
      reason: 'invalid',
      issues: ['schema'],
    });
  });

  test('an inconsistent spec, so that extract.datetime re-parses it', () => {
    expect(resolveEgyptianExpression(spec({ anchor: 'weekday' }), ctx)).toEqual({
      ok: false,
      reason: 'invalid',
      issues: ['weekday_anchor_without_weekday'],
    });
  });

  test('a raw that is not in the text', () => {
    const result = resolveEgyptianExpression(fromNow('كمان ساعتين', { hours: 2 }), ctx, {
      text: 'كلم أحمد بكرة',
    });
    expect(result).toEqual({ ok: false, reason: 'invalid', issues: ['raw_not_found'] });
    const found = resolveEgyptianExpression(fromNow('كمان ساعتين', { hours: 2 }), ctx, {
      text: 'كلم أحمد كمان ساعتين',
    });
    expect(found.ok).toBe(true);
  });

  test('rules that later tasks build say so, without calling the injected providers', () => {
    // R16 «بعد العيد» is built (calendar-events.test.ts); an absolute date (R15) is not yet.
    const date = spec({
      raw: '15/3',
      anchor: 'date',
      date: { day: 15, month: 3, year: null, calendar: 'gregorian' },
    });
    expect(resolveEgyptianExpression(date, ctx)).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'anchor:date',
    });
    expect(
      resolveEgyptianExpression(spec({ raw: 'بعد الضهر', part_of_day: 'after_dhuhr' }), ctx),
    ).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'anchor:none',
    });
    const remind = spec({ raw: 'كمان ساعتين الصبح', anchor: 'now', part_of_day: 'morning' });
    expect(resolveEgyptianExpression(remind, ctx)).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'now_with_qualifiers',
    });
  });
});
