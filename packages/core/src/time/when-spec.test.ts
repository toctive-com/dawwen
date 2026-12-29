// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { type WhenPoint, type WhenSpec, whenSpecIssues, whenSpecSchema } from './when-spec.js';

const POINT: WhenPoint = {
  raw: '',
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
};
const point = (fields: Partial<WhenPoint>): WhenPoint => ({ ...POINT, ...fields });
/** The defaults of 03-ai §5.4.2: only the fields that differ are written. */
const spec = (fields: Partial<WhenSpec>): WhenSpec => ({
  ...POINT,
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});
const offset = (fields: Partial<NonNullable<WhenPoint['offset']>>) => ({
  minutes: 0,
  hours: 0,
  days: 0,
  weeks: 0,
  months: 0,
  ...fields,
});
const spoken = (hour: number) => ({ hour, minute: 0, clock: '12h_spoken' as const });
const gregorian = (day: number, month: number) => ({
  day,
  month,
  year: null,
  calendar: 'gregorian' as const,
});

/** One spec per example of the 03-ai §5.4.2 table, which the T2.4-90 fixtures start from. */
const EXAMPLES: [string, WhenSpec][] = [
  ['بكرة', spec({ raw: 'بكرة', anchor: 'tomorrow' })],
  ['بعد الضهر', spec({ raw: 'بعد الضهر', part_of_day: 'after_dhuhr' })],
  ['الصبح بدري', spec({ raw: 'الصبح بدري', part_of_day: 'early_morning' })],
  ['نص الليل', spec({ raw: 'نص الليل', part_of_day: 'midnight' })],
  ['الساعة ٥', spec({ raw: 'الساعة ٥', time: spoken(5), ambiguity_hint: 'bare_hour' })],
  ['كمان ساعتين', spec({ raw: 'كمان ساعتين', anchor: 'now', offset: offset({ hours: 2 }) })],
  ['بعد نص ساعة', spec({ raw: 'بعد نص ساعة', anchor: 'now', offset: offset({ minutes: 30 }) })],
  ['آخر النهار', spec({ raw: 'آخر النهار', anchor: 'today', part_of_day: 'work_end' })],
  ['الخميس', spec({ raw: 'الخميس', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' })],
  [
    'الخميس الجاي',
    spec({
      raw: 'الخميس الجاي',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'next',
      ambiguity_hint: 'near_weekday',
    }),
  ],
  [
    'الأسبوع الجاي',
    spec({ raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next', relation: 'by' }),
  ],
  [
    'آخر الأسبوع',
    spec({ raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' }),
  ],
  [
    'أول الأسبوع الجاي',
    spec({ raw: 'أول الأسبوع الجاي', anchor: 'week', qualifier: 'next', week_part: 'start' }),
  ],
  ['آخر الشهر', spec({ raw: 'آخر الشهر', anchor: 'month', qualifier: 'this', month_part: 'end' })],
  ['نص الشهر', spec({ raw: 'نص الشهر', anchor: 'month', qualifier: 'this', month_part: 'mid' })],
  [
    'قبل الخميس',
    spec({
      raw: 'قبل الخميس',
      relation: 'before',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
    }),
  ],
  [
    'من الحد للخميس',
    spec({
      raw: 'من الحد للخميس',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'sun',
      range_end: point({ raw: 'الخميس', anchor: 'weekday', weekday: 'thu' }),
    }),
  ],
  [
    'كل يوم حد',
    spec({
      raw: 'كل يوم حد',
      recurrence: {
        freq: 'weekly',
        interval: 1,
        byday: ['sun'],
        bymonthday: null,
        month_part: null,
      },
    }),
  ],
  [
    'كل أول شهر',
    spec({
      raw: 'كل أول شهر',
      recurrence: { freq: 'monthly', interval: 1, byday: [], bymonthday: 1, month_part: null },
    }),
  ],
  [
    'كل جمعة بعد الصلاة',
    spec({
      raw: 'كل جمعة بعد الصلاة',
      part_of_day: 'after_jumuah',
      recurrence: {
        freq: 'weekly',
        interval: 1,
        byday: ['fri'],
        bymonthday: null,
        month_part: null,
      },
    }),
  ],
  [
    'بعد العيد',
    spec({
      raw: 'بعد العيد',
      relation: 'after',
      anchor: 'hijri_event',
      hijri_event: 'eid',
      ambiguity_hint: 'which_eid',
    }),
  ],
  [
    'قبل رمضان بأسبوع',
    spec({
      raw: 'قبل رمضان بأسبوع',
      anchor: 'hijri_event',
      hijri_event: 'ramadan_start',
      offset: offset({ weeks: -1 }),
    }),
  ],
  [
    'في العشر الأواخر',
    spec({ raw: 'في العشر الأواخر', anchor: 'hijri_event', hijri_event: 'ramadan_last_ten' }),
  ],
  ['بعد الفطار', spec({ raw: 'بعد الفطار', part_of_day: 'after_iftar' })],
  [
    'Sunday الجاية',
    spec({ raw: 'Sunday الجاية', anchor: 'weekday', weekday: 'sun', qualifier: 'next' }),
  ],
  ['el sobh', spec({ raw: 'el sobh', part_of_day: 'morning' })],
  ['15/3', spec({ raw: '15/3', anchor: 'date', date: gregorian(15, 3) })],
  ['في أقرب وقت', spec({ raw: 'في أقرب وقت', fuzzy: 'asap' })],
  [
    'بعد صلاة الجمعة',
    spec({
      raw: 'بعد صلاة الجمعة',
      anchor: 'weekday',
      weekday: 'fri',
      qualifier: 'plain',
      part_of_day: 'after_jumuah',
    }),
  ],
  [
    'عندي ميتنج الخميس الساعة ١١',
    spec({
      raw: 'الخميس الساعة ١١',
      role: 'start',
      anchor: 'weekday',
      weekday: 'thu',
      time: spoken(11),
    }),
  ],
  [
    'قعدت من ٣ لـ٥',
    spec({
      raw: 'من ٣ لـ٥',
      role: 'log',
      relation: 'range',
      anchor: 'today',
      time: spoken(3),
      range_end: point({ anchor: 'today', time: spoken(5) }),
    }),
  ],
  [
    'في رمضان',
    spec({ raw: 'في رمضان', relation: 'range', anchor: 'hijri_event', hijri_event: 'ramadan' }),
  ],
  [
    '١٥ رمضان',
    spec({
      raw: '١٥ رمضان',
      anchor: 'date',
      date: { day: 15, month: 9, year: null, calendar: 'hijri' },
    }),
  ],
];

describe('WhenSpec v1 (03-ai §5.4.1)', () => {
  test.each(EXAMPLES)('«%s» parses and is consistent', (_, example) => {
    expect(whenSpecSchema.parse(example)).toEqual(example);
    expect(whenSpecIssues(example)).toEqual([]);
  });

  test('only version 1, and every field must be given (the wire form sends nulls)', () => {
    const [, first] = EXAMPLES[0]!;
    expect(whenSpecSchema.safeParse({ ...first, v: 2 }).success).toBe(false);
    const { weekday: _, ...missing } = first;
    expect(whenSpecSchema.safeParse(missing).success).toBe(false);
    expect(whenSpecSchema.safeParse({ ...first, part_of_day: 'brunch' }).success).toBe(false);
    expect(
      whenSpecSchema.safeParse({ ...first, time: { hour: 1.5, minute: 0, clock: '24h' } }).success,
    ).toBe(false);
  });
});

describe('specs that no rule can resolve (03-ai §5.4.3 trigger 1)', () => {
  test.each<[string, Partial<WhenSpec>, string]>([
    ['an empty raw', { raw: ' ', anchor: 'tomorrow' }, 'empty_raw'],
    [
      'a weekday on another anchor',
      { anchor: 'today', weekday: 'thu' },
      'weekday_without_weekday_anchor',
    ],
    ['a weekday anchor without its day', { anchor: 'weekday' }, 'weekday_anchor_without_weekday'],
    ['a Hijri event without its anchor', { hijri_event: 'eid' }, 'hijri_event_mismatch'],
    ['a Hijri anchor without its event', { anchor: 'hijri_event' }, 'hijri_event_mismatch'],
    ['a date anchor without a date', { anchor: 'date' }, 'date_mismatch'],
    ['a date on another anchor', { date: gregorian(15, 3) }, 'date_mismatch'],
    ['the 32nd', { anchor: 'date', date: gregorian(32, 3) }, 'date_out_of_range'],
    ['month 13', { anchor: 'date', date: gregorian(1, 13) }, 'date_out_of_range'],
    [
      'the 31st of a Hijri month',
      { anchor: 'date', date: { day: 31, month: 9, year: null, calendar: 'hijri' } },
      'date_out_of_range',
    ],
    [
      'a date with neither day nor month',
      { anchor: 'date', date: { day: null, month: null, year: 2027, calendar: 'gregorian' } },
      'date_out_of_range',
    ],
    ['a week part without a week', { anchor: 'today', week_part: 'end' }, 'week_part_without_week'],
    [
      'a month part without a month',
      { anchor: 'week', month_part: 'end' },
      'month_part_without_month',
    ],
    [
      'a weekday with a month part',
      { anchor: 'weekday', weekday: 'thu', month_part: 'end' },
      'weekday_with_month_part',
    ],
    ['an offset from nothing', { offset: offset({ hours: 2 }) }, 'offset_without_anchor'],
    ['hour 25', { time: { hour: 25, minute: 0, clock: '24h' } }, 'time_out_of_range'],
    ['a spoken hour 13', { time: spoken(13) }, 'time_out_of_range'],
    ['minute 60', { time: { hour: 5, minute: 60, clock: '24h' } }, 'time_out_of_range'],
    ['a range without an end', { anchor: 'today', relation: 'range' }, 'range_without_end'],
    [
      'an end without a range',
      { anchor: 'today', range_end: point({ anchor: 'tomorrow' }) },
      'end_without_range',
    ],
    ['a fuzzy date with a day', { anchor: 'tomorrow', fuzzy: 'soon' }, 'fuzzy_with_date'],
    [
      'a recurrence every 0 weeks',
      {
        recurrence: {
          freq: 'weekly',
          interval: 0,
          byday: ['sun'],
          bymonthday: null,
          month_part: null,
        },
      },
      'recurrence_out_of_range',
    ],
    [
      'a recurrence on day 32',
      { recurrence: { freq: 'monthly', interval: 1, byday: [], bymonthday: 32, month_part: null } },
      'recurrence_out_of_range',
    ],
  ])('%s', (_, fields, issue) => {
    expect(whenSpecIssues(spec({ raw: 'x', ...fields }))).toContain(issue);
  });

  test('the end of a range is checked like its start', () => {
    const bad = spec({
      raw: 'من الحد',
      relation: 'range',
      anchor: 'weekday',
      weekday: 'sun',
      range_end: point({ anchor: 'weekday' }),
    });
    expect(whenSpecIssues(bad)).toEqual(['weekday_anchor_without_weekday']);
  });

  test('a span needs no end: «في رمضان», a whole week or month', () => {
    const week = spec({
      raw: 'طول الأسبوع ده',
      relation: 'range',
      anchor: 'week',
      qualifier: 'this',
    });
    expect(whenSpecIssues(week)).toEqual([]);
    const lastTen = spec({
      raw: 'العشر الأواخر',
      relation: 'range',
      anchor: 'hijri_event',
      hijri_event: 'ramadan_last_ten',
    });
    expect(whenSpecIssues(lastTen)).toEqual([]);
    const eid = spec({
      raw: 'العيد',
      relation: 'range',
      anchor: 'hijri_event',
      hijri_event: 'eid',
    });
    expect(whenSpecIssues(eid)).toEqual(['range_without_end']);
    const weekEnd = spec({
      raw: 'آخر الأسبوع',
      relation: 'range',
      anchor: 'week',
      qualifier: 'this',
      week_part: 'end',
    });
    expect(whenSpecIssues(weekEnd)).toEqual(['range_without_end']);
  });

  test('the last day of the month is -1', () => {
    const last = spec({
      raw: 'كل آخر شهر',
      recurrence: { freq: 'monthly', interval: 1, byday: [], bymonthday: -1, month_part: null },
    });
    expect(whenSpecIssues(last)).toEqual([]);
  });

  test('raw must be in the clean text, after the Arabic fold', () => {
    const thursday = spec({
      raw: 'آخر الأسبوع',
      anchor: 'week',
      qualifier: 'this',
      week_part: 'end',
    });
    expect(whenSpecIssues(thursday, 'لازم أخلص التقرير اخر الاسبوع')).toEqual([]);
    expect(whenSpecIssues(thursday, 'لازم أخلص التقرير بكرة')).toEqual(['raw_not_found']);
    const hour = spec({ raw: 'الساعة ٥', time: spoken(5) });
    expect(whenSpecIssues(hour, 'كلم أحمد الساعة 5')).toEqual([]);
    expect(whenSpecIssues(spec({ raw: 'Bokra', anchor: 'tomorrow' }), 'kalem ahmed bokra')).toEqual(
      [],
    );
  });
});
