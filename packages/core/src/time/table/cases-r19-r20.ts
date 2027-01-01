// SPDX-License-Identifier: AGPL-3.0-only
// F2.4 table rows R19 (absolute dates, D/M order) and R20 (fuzzy: no due date). Said on Sunday 2027-01-10 at 10:00
// unless a case says otherwise.
import type { WhenSpec } from '../when-spec.js';
import { date, instant, point, range, type TableCase } from './harness.js';

const cairo = (day: string, time: string) => `${day}T${time}:00+02:00`;
const SUN_10 = cairo('2027-01-10', '10:00');

const dated = (
  raw: string,
  day: number | null,
  month: number | null,
  year: number | null = null,
  calendar: 'gregorian' | 'hijri' = 'gregorian',
  fields: Partial<WhenSpec> = {},
): Partial<WhenSpec> => ({ raw, anchor: 'date', date: { day, month, year, calendar }, ...fields });

const r19 = (
  title: string,
  spec: Partial<WhenSpec>,
  value: string,
  fields: Partial<TableCase> = {},
): TableCase => ({
  rule: 'R19',
  title,
  now: SUN_10,
  spec,
  expected: { value: date(value), precision: 'day' },
  ...fields,
});

const r19s: TableCase[] = [
  r19('«15/3» is 15 March (D/M, the Egyptian order)', dated('15/3', 15, 3), '2027-03-15'),
  r19('«3/4» is 3 April, not 4 March', dated('3/4', 3, 4), '2027-04-03'),
  r19('«١٥ مارس» with Eastern digits is 15 March', dated('١٥ مارس', 15, 3), '2027-03-15'),
  r19('«15 March» is 15 March', dated('15 March', 15, 3), '2027-03-15'),
  r19('«خمستاشر تلاتة» is 15 March', dated('خمستاشر تلاتة', 15, 3), '2027-03-15'),
  r19('«5/1», past this year, is next year’s', dated('5/1', 5, 1), '2028-01-05'),
  r19('«10/1» said on 10 January is today', dated('10/1', 10, 1), '2027-01-10'),
  r19(
    'a time log «5/1» is the past one',
    dated('5/1', 5, 1, null, 'gregorian', { role: 'log' }),
    '2027-01-05',
  ),
  r19('«15/3/2028» keeps the year said', dated('15/3/2028', 15, 3, 2028), '2028-03-15'),
  r19('«1/1» said 31 December is the next day', dated('1/1', 1, 1), '2027-01-01', {
    now: cairo('2026-12-31', '10:00'),
  }),
  r19('«يوم 20» is the 20th of this month', dated('يوم 20', 20, null), '2027-01-20'),
  r19('«يوم 5» past this month is next month’s', dated('يوم 5', 5, null), '2027-02-05'),
  r19('«29/2» said in 2027 is the next leap day', dated('29/2', 29, 2), '2028-02-29'),
  r19(
    '«1 رمضان» is the Hijri date, 8 February 2027',
    dated('1 رمضان', 1, 9, null, 'hijri'),
    '2027-02-08',
  ),
  r19(
    '«قبل 15/3» is due the 14th',
    dated('قبل 15/3', 15, 3, null, 'gregorian', { relation: 'before' }),
    '2027-03-14',
  ),
  {
    rule: 'R19',
    title: '«15/3 الساعة 5» is 15 March at 17:00',
    now: SUN_10,
    spec: dated('15/3 الساعة 5', 15, 3),
    expected: { value: instant(cairo('2027-03-15', '17:00')), precision: 'exact' },
  },
  {
    rule: 'R19',
    title: '«من 28/12 لـ 3/1» crosses the year',
    now: cairo('2027-12-01', '10:00'),
    spec: dated('من 28/12 لـ 3/1', 28, 12, null, 'gregorian', {
      relation: 'range',
      range_end: point({
        raw: '3/1',
        anchor: 'date',
        date: { day: 3, month: 1, year: null, calendar: 'gregorian' },
      }),
    }),
    expected: { value: range('2027-12-28', '2028-01-03'), rule: 'R14' },
  },
];

const fuzzy = (
  raw: string,
  kind: NonNullable<WhenSpec['fuzzy']>,
  fields: Partial<WhenSpec> = {},
) => ({
  raw,
  fuzzy: kind,
  ...fields,
});

const r20s: TableCase[] = [
  {
    rule: 'R20',
    title: '«في أقرب وقت» has no due date, precision fuzzy',
    now: SUN_10,
    spec: fuzzy('في أقرب وقت', 'asap'),
    expected: { value: { kind: 'fuzzy' }, precision: 'fuzzy' },
  },
  {
    rule: 'R20',
    title: '«قريب» has no due date, precision fuzzy',
    now: SUN_10,
    spec: fuzzy('قريب', 'soon'),
    expected: { value: { kind: 'fuzzy' }, precision: 'fuzzy' },
  },
  {
    rule: 'R20',
    title: '«الفترة الجاية» has no due date, precision fuzzy',
    now: SUN_10,
    spec: fuzzy('الفترة الجاية', 'coming_period'),
    expected: { value: { kind: 'fuzzy' }, precision: 'fuzzy' },
  },
  {
    rule: 'R20',
    title: 'a start «قريب» is fuzzy too',
    now: SUN_10,
    spec: fuzzy('قريب', 'soon', { role: 'start' }),
    expected: { value: { kind: 'fuzzy' }, precision: 'fuzzy' },
  },
  {
    rule: 'R20',
    title: '«soon» (code-switched) is fuzzy',
    now: cairo('2027-06-01', '23:00'),
    spec: fuzzy('soon', 'soon'),
    expected: { value: { kind: 'fuzzy' }, precision: 'fuzzy', ambiguity: null },
  },
  {
    rule: 'R20',
    title: 'a fuzzy phrase with a day is unreadable: `extract.datetime` re-reads it',
    now: SUN_10,
    spec: fuzzy('قريب بكرة', 'soon', { anchor: 'tomorrow' }),
    expected: { refused: 'invalid' },
  },
];

export const CASES_R19_R20: readonly TableCase[] = [...r19s, ...r20s];
