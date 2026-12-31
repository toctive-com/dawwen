// SPDX-License-Identifier: AGPL-3.0-only
// R19, an absolute date, through `resolveEgyptianExpression`: which year a date without one means, a day or a month
// alone, Hijri dates, relations and ranges. Fixed `now`: Sunday 2027-01-10 10:00 Cairo unless a test says otherwise.
import { describe, expect, test } from 'vitest';
import { umAlQura } from '../calendar/hijri.js';
import { calendarProvider } from '../calendar/provider.js';
import { resolveContext } from './context.js';
import { prayerTimesAt } from './prayer.js';
import { resolveEgyptianExpression, type ResolveResult } from './resolve.js';
import type { WhenPoint, WhenSpec } from './when-spec.js';

const context = (now = '2027-01-10T10:00:00+02:00') =>
  resolveContext({
    now: new Date(now),
    prayer_times: prayerTimesAt(),
    hijri: umAlQura,
    calendar: calendarProvider(),
  });

type DateFields = NonNullable<WhenPoint['date']>;
const gregorian = (day: number | null, month: number | null, year: number | null = null) =>
  ({ day, month, year, calendar: 'gregorian' }) satisfies DateFields;
const hijri = (day: number | null, month: number | null, year: number | null = null) =>
  ({ day, month, year, calendar: 'hijri' }) satisfies DateFields;

const point = (date: DateFields, fields: Partial<WhenPoint> = {}): WhenPoint => ({
  raw: 'x',
  anchor: 'date',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
  ...fields,
});

const spec = (date: DateFields, fields: Partial<WhenSpec> = {}): WhenSpec => ({
  ...point(date),
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});

const value = (result: ResolveResult) => {
  if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
  return result.resolution.value;
};
const resolve = (input: WhenSpec, now?: string) => resolveEgyptianExpression(input, context(now));
const day = (input: WhenSpec, now?: string) => value(resolve(input, now));

describe('R19 Gregorian dates', () => {
  test('«15/3» is this year when still to come, and the rule says R19 at day precision', () => {
    const result = resolve(spec(gregorian(15, 3)));
    expect(result).toMatchObject({
      ok: true,
      resolution: {
        rule: 'R19',
        precision: 'day',
        value: { kind: 'date', date: '2027-03-15' },
      },
    });
  });

  test('today is still to come; yesterday is next year', () => {
    expect(day(spec(gregorian(10, 1)))).toEqual({ kind: 'date', date: '2027-01-10' });
    expect(day(spec(gregorian(9, 1)))).toEqual({ kind: 'date', date: '2028-01-09' });
  });

  test('a year that was said is kept, even in the past; two digits are this century', () => {
    expect(day(spec(gregorian(15, 3, 2026)))).toEqual({ kind: 'date', date: '2026-03-15' });
    expect(day(spec(gregorian(15, 3, 27)))).toEqual({ kind: 'date', date: '2027-03-15' });
  });

  test('«29/2» without a year waits for the next leap year', () => {
    expect(day(spec(gregorian(29, 2)))).toEqual({ kind: 'date', date: '2028-02-29' });
  });

  test('a date that does not exist in the year said is refused, so extract.datetime re-reads it', () => {
    expect(resolve(spec(gregorian(31, 2, 2027)))).toEqual({
      ok: false,
      reason: 'invalid',
      issues: ['date_out_of_range'],
    });
    expect(resolve(spec(gregorian(29, 2, 2028))).ok).toBe(true);
  });

  test('a year must be two digits or plausible: «202» is a slip, refused for a re-read', () => {
    for (const year of [202, 12345, -1, 1899, 2200]) {
      expect(resolve(spec(gregorian(15, 3, year))), String(year)).toEqual({
        ok: false,
        reason: 'invalid',
        issues: ['date_out_of_range'],
      });
    }
    expect(resolve(spec(hijri(1, 9, 1700))).ok).toBe(false);
  });

  test("«قبل 15/3» said on 15/3 is before next year's; «قبل مارس» in March before next March", () => {
    expect(
      day(spec(gregorian(15, 3), { relation: 'before' }), '2027-03-15T10:00:00+02:00'),
    ).toEqual({
      kind: 'date',
      date: '2028-03-14',
    });
    expect(
      day(spec(gregorian(null, 3), { relation: 'before' }), '2027-03-10T10:00:00+02:00'),
    ).toEqual({ kind: 'date', date: '2028-02-29' });
    // A year that was said stays, even when its day has passed.
    expect(
      day(spec(gregorian(15, 3, 2027), { relation: 'before' }), '2027-03-15T10:00:00+02:00'),
    ).toEqual({ kind: 'date', date: '2027-03-14' });
  });

  test('a range whose end, with its year, is before its start is refused', () => {
    const range = spec(gregorian(1, 1), {
      relation: 'range',
      range_end: point(gregorian(5, 1, 2027)),
    });
    expect(resolve(range)).toEqual({
      ok: false,
      reason: 'invalid',
      issues: ['range_end_before_start'],
    });
  });

  test('a time log leans back: «15/3» logged in January is last March', () => {
    expect(day(spec(gregorian(15, 3), { role: 'log' }))).toEqual({
      kind: 'date',
      date: '2026-03-15',
    });
    expect(day(spec(gregorian(5, 1), { role: 'log' }))).toEqual({
      kind: 'date',
      date: '2027-01-05',
    });
  });

  test('«يوم 15» alone is this month, «يوم 5» next month; «يوم 31» skips the months without one', () => {
    expect(day(spec(gregorian(15, null)))).toEqual({ kind: 'date', date: '2027-01-15' });
    expect(day(spec(gregorian(5, null)))).toEqual({ kind: 'date', date: '2027-02-05' });
    expect(day(spec(gregorian(31, null)), '2027-02-10T10:00:00+02:00')).toEqual({
      kind: 'date',
      date: '2027-03-31',
    });
  });

  test('«في مارس» is the whole month; a deadline «لحد مارس» is its last day', () => {
    const march = resolve(spec(gregorian(null, 3), { relation: 'range' }));
    expect(march).toMatchObject({
      ok: true,
      resolution: {
        precision: 'month',
        value: { kind: 'range', start: '2027-03-01', end: '2027-03-31' },
      },
    });
    expect(day(spec(gregorian(null, 3), { relation: 'by' }))).toEqual({
      kind: 'date',
      date: '2027-03-31',
    });
  });

  test('relations: «قبل 15/3» is the 14th, «بعد 15/3» the 16th', () => {
    expect(day(spec(gregorian(15, 3), { relation: 'before' }))).toEqual({
      kind: 'date',
      date: '2027-03-14',
    });
    expect(day(spec(gregorian(15, 3), { relation: 'after' }))).toEqual({
      kind: 'date',
      date: '2027-03-16',
    });
  });

  test('«من 28/12 لـ 3/1» ends in the next year, counted from its start', () => {
    const range = spec(gregorian(28, 12), {
      relation: 'range',
      range_end: point(gregorian(3, 1)),
    });
    expect(day(range)).toEqual({ kind: 'range', start: '2027-12-28', end: '2028-01-03' });
  });

  test("a part of the day on a date is that day's: «15/3 بعد الضهر» is Dhuhr + 30 on 15 March", () => {
    const result = resolve(spec(gregorian(15, 3), { part_of_day: 'after_dhuhr' }));
    expect(result).toMatchObject({ ok: true, resolution: { precision: 'exact' } });
    const at = value(result);
    expect(at.kind === 'instant' && at.at.startsWith('2027-03-15T')).toBe(true);
  });
});

describe('R19 Hijri dates', () => {
  test('«١٠ رمضان» is the 10th of the coming Ramadan (1448 starts 2027-02-08)', () => {
    expect(day(spec(hijri(10, 9)))).toEqual({ kind: 'date', date: '2027-02-17' });
  });

  test('«٣٠ رمضان» in a Ramadan of 29 days is its last day, not a later year', () => {
    // Ramadan 1448 is 2027-02-08 … 2027-03-08 in the table: 29 days.
    expect(day(spec(hijri(30, 9)))).toEqual({ kind: 'date', date: '2027-03-08' });
  });

  test('a Hijri month alone is the whole month', () => {
    expect(day(spec(hijri(null, 9), { relation: 'range' }))).toEqual({
      kind: 'range',
      start: '2027-02-08',
      end: '2027-03-08',
    });
  });

  test('a Hijri date outside the Umm al-Qura table is not resolved yet, not refused', () => {
    expect(resolve(spec(hijri(1, 9, 1500)))).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'date_beyond_calendar',
    });
  });
});
