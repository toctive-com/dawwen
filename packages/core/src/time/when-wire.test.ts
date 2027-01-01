// SPDX-License-Identifier: AGPL-3.0-only
// The wire form of 03-ai §5.4.4 (T2.4-90): every §5.4.2 fixture round-trips, so extending `WhenSpec` without extending
// the wire form fails here; `fromWire` refuses what the resolver refuses.
import { describe, expect, test } from 'vitest';
import { F2_4_ROWS, fullSpec } from '../../test/f2-4-rows.js';
import {
  fromWire,
  toWire,
  type WhenSpecWire,
  whenSpecWireSchema,
  WhenWireError,
} from './when-wire.js';
import { type WhenSpec, whenSpecSchema } from './when-spec.js';

const fixtureSpec = (abridged: Record<string, unknown>): WhenSpec =>
  whenSpecSchema.parse(fullSpec(abridged));

const tomorrow = fixtureSpec({ raw: 'بكرة', anchor: 'tomorrow' });
const wire = (fields: Partial<WhenSpecWire>): WhenSpecWire => ({ ...toWire(tomorrow), ...fields });

describe('toWire / fromWire', () => {
  test.each(F2_4_ROWS.fixtures.map((fixture) => [fixture.id, fixture] as const))(
    '%s round-trips',
    (_, fixture) => {
      const spec = fixtureSpec(fixture.spec);
      const flat = toWire(spec);
      expect(whenSpecWireSchema.strict().safeParse(flat).success).toBe(true);
      expect(fromWire(flat, fixture.text)).toEqual({ ok: true, spec });
    },
  );

  test('the wire form is flat: no nested object and no null', () => {
    const flat = toWire(
      fixtureSpec({
        raw: 'من ٣ لـ٥',
        role: 'log',
        relation: 'range',
        anchor: 'today',
        time: { hour: 3, minute: 0, clock: '12h_spoken' },
        range_end: { raw: '', anchor: 'today', time: { hour: 5, minute: 0, clock: '12h_spoken' } },
      }),
    );
    for (const [key, value] of Object.entries(flat)) {
      expect(value, key).not.toBeNull();
      if (typeof value === 'object') expect(Array.isArray(value), key).toBe(true);
    }
    expect(flat).toMatchObject({ time: '3:00', end_anchor: 'today', end_time: '5:00' });
  });

  test('a date is one text with blank parts; a Hijri date starts with h', () => {
    const date = (fields: Record<string, unknown>) =>
      toWire(fixtureSpec({ raw: 'x', anchor: 'date', date: fields })).date;
    expect(date({ day: 15, month: 3, year: null, calendar: 'gregorian' })).toBe('15/3/');
    expect(date({ day: null, month: 3, year: 2027, calendar: 'gregorian' })).toBe('/3/2027');
    expect(date({ day: 10, month: 9, year: null, calendar: 'hijri' })).toBe('h10/9/');
  });

  test('the offset is one amount with a unit; minutes with hours and days with weeks add up', () => {
    const offset = (fields: Record<string, number>) =>
      toWire(fixtureSpec({ raw: 'x', anchor: 'now', offset: fields }));
    expect(offset({ weeks: -1 })).toMatchObject({ offset: -1, offset_unit: 'weeks' });
    expect(offset({ hours: 2, minutes: 30 })).toMatchObject({
      offset: 150,
      offset_unit: 'minutes',
    });
    expect(offset({ weeks: 1, days: 2 })).toMatchObject({ offset: 9, offset_unit: 'days' });
    expect(() => offset({ months: 1, days: 2 })).toThrow(WhenWireError);
    expect(() => offset({ days: 1, hours: 2 })).toThrow(WhenWireError);
  });

  test('a recurrence keeps «last day» as -1 and «no day» as 0', () => {
    const monthly = fixtureSpec({
      raw: 'كل آخر شهر',
      recurrence: { freq: 'monthly', interval: 1, byday: [], bymonthday: -1, month_part: null },
    });
    expect(toWire(monthly)).toMatchObject({ rec_freq: 'monthly', rec_bymonthday: -1 });
    expect(toWire(tomorrow)).toMatchObject({ rec_freq: 'none', rec_bymonthday: 0, rec_byday: [] });
  });

  test('fromWire refuses a malformed text or a field that contradicts its neighbour', () => {
    for (const fields of [
      { date: '15-3' },
      { date: '15/3' },
      { time: '5' },
      { time: '5:00', time_clock: 'none' as const },
      { time: '', time_clock: '24h' as const },
      { offset: 2, offset_unit: 'none' as const },
      { end_raw: 'الخميس' },
      { end_time: '5:00' },
      { rec_interval: 1 },
      { rec_byday: ['sun' as const] },
      { offset: 1.5, offset_unit: 'hours' as const },
    ] satisfies Partial<WhenSpecWire>[]) {
      expect(fromWire(wire(fields)), JSON.stringify(fields)).toEqual({
        ok: false,
        issues: ['schema'],
      });
    }
    expect(fromWire({ raw: 'بكرة' })).toEqual({ ok: false, issues: ['schema'] });
  });

  test('fromWire refuses the inconsistent combinations the resolver refuses (§5.4.3 trigger 1)', () => {
    expect(fromWire(wire({ anchor: 'weekday', weekday: 'thu', month_part: 'end' }))).toEqual({
      ok: false,
      issues: ['month_part_without_month', 'weekday_with_month_part'],
    });
    expect(fromWire(wire({ relation: 'range' }))).toEqual({
      ok: false,
      issues: ['range_without_end'],
    });
    expect(fromWire(wire({ raw: '' }))).toEqual({ ok: false, issues: ['empty_raw'] });
    expect(fromWire(wire({}), 'هخلصه النهارده')).toEqual({ ok: false, issues: ['raw_not_found'] });
    expect(fromWire(wire({}), 'هخلصه بكره')).toMatchObject({ ok: true });
  });
});
