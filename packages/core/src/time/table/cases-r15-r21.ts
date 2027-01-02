// SPDX-License-Identifier: AGPL-3.0-only
// F2.4 table rows R15–R18 and R21: recurrences (R15), Hijri events (R16), Ramadan parts of the day (R17), code-switched
// and Franco phrases (R18) and Egyptian public holidays (R21, D-041). R19 and R20 are in `cases-r19-r20.ts`.
// The built-in calendar (core/calendar, T2.4-05), 1448 AH: Ramadan 2027-02-08 … 03-08, Eid al-Fitr 03-09 … 03-11,
// Arafat 05-15, Eid al-Adha 05-16 … 05-19; 1449 AH: Ramadan 2028-01-28 … 02-25, Eid al-Fitr 2028-02-26.
// Holidays 2027: 25 January, Sinai 04-25, Labour Day 05-01, Sham el-Nessim 05-03 (Coptic Easter 05-02), 30 June,
// 23 July, Hijri new year 06-06, Mawlid 08-14, 6 October.
import type { CalendarOverrideRow } from '../../calendar/provider.js';
import type { RecurrenceTime, ResolvedValue } from '../resolution.js';
import type { WhenSpec, WhenWeekday } from '../when-spec.js';
import { date, instant, offset, point, range, type TableCase } from './harness.js';

const cairo = (day: string, time: string) => `${day}T${time}:00+02:00`;
const at = (day: string, time: string) => instant(cairo(day, time));
const SUN = '2027-01-10';
const SUN_10 = cairo(SUN, '10:00');

// ── R15 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const recurrence = (
  freq: NonNullable<WhenSpec['recurrence']>['freq'],
  fields: Partial<NonNullable<WhenSpec['recurrence']>> = {},
): NonNullable<WhenSpec['recurrence']> => ({
  freq,
  interval: 1,
  byday: [],
  bymonthday: null,
  month_part: null,
  ...fields,
});
const series = (
  rrule: string,
  start: string,
  time: RecurrenceTime,
  first: string,
): ResolvedValue => ({
  kind: 'recurrence',
  rrule,
  start,
  time,
  first,
});
const DAY: RecurrenceTime = { kind: 'day' };
const clock = (hour: number, minute = 0): RecurrenceTime => ({ kind: 'clock', hour, minute });
const prayer = (
  name: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha',
  relation: 'after' | 'before',
  offset_min: number,
): RecurrenceTime => ({ kind: 'prayer', anchor: { prayer: name, relation, offset_min } });

const r15Case = (
  title: string,
  spec: Partial<WhenSpec>,
  value: ResolvedValue,
  precision: 'day' | 'exact',
  fields: Partial<TableCase> = {},
): TableCase => ({
  rule: 'R15',
  title,
  now: SUN_10,
  spec,
  expected: { value, precision, ambiguity: null, confidence: 1 },
  ...fields,
});
const weekly = (byday: WhenWeekday[], fields: Partial<NonNullable<WhenSpec['recurrence']>> = {}) =>
  recurrence('weekly', { byday, ...fields });

const r15: TableCase[] = [
  r15Case(
    '«كل يوم حد» is FREQ=WEEKLY;BYDAY=SU, a day series starting today',
    {
      raw: 'كل يوم حد',
      anchor: 'weekday',
      weekday: 'sun',
      qualifier: 'plain',
      recurrence: weekly([]),
    },
    series('FREQ=WEEKLY;BYDAY=SU', SUN, DAY, SUN),
    'day',
  ),
  r15Case(
    '«كل حد» with BYDAY from the model is the same rule',
    { raw: 'كل حد', recurrence: weekly(['sun']) },
    series('FREQ=WEEKLY;BYDAY=SU', SUN, DAY, SUN),
    'day',
  ),
  r15Case(
    '«كل يوم حد» said Sunday 23:00 still starts today (a day series)',
    { raw: 'كل حد', recurrence: weekly(['sun']) },
    series('FREQ=WEEKLY;BYDAY=SU', SUN, DAY, SUN),
    'day',
    { now: cairo(SUN, '23:00') },
  ),
  r15Case(
    '«كل أول شهر» is FREQ=MONTHLY;BYMONTHDAY=1 from 1 February',
    { raw: 'كل أول شهر', recurrence: recurrence('monthly', { bymonthday: 1 }) },
    series('FREQ=MONTHLY;BYMONTHDAY=1', '2027-02-01', DAY, '2027-02-01'),
    'day',
  ),
  r15Case(
    '«كل أول شهر» as a month part is the same rule',
    { raw: 'كل أول شهر', recurrence: recurrence('monthly', { month_part: 'start' }) },
    series('FREQ=MONTHLY;BYMONTHDAY=1', '2027-02-01', DAY, '2027-02-01'),
    'day',
  ),
  r15Case(
    '«كل آخر شهر» is BYMONTHDAY=-1',
    { raw: 'كل آخر شهر', recurrence: recurrence('monthly', { bymonthday: -1 }) },
    series('FREQ=MONTHLY;BYMONTHDAY=-1', '2027-01-31', DAY, '2027-01-31'),
    'day',
  ),
  r15Case(
    '«كل نص شهر» is BYMONTHDAY=15',
    { raw: 'كل نص شهر', recurrence: recurrence('monthly', { month_part: 'mid' }) },
    series('FREQ=MONTHLY;BYMONTHDAY=15', '2027-01-15', DAY, '2027-01-15'),
    'day',
  ),
  r15Case(
    '«كل يوم الصبح» is daily at 09:00, from tomorrow (today’s 09:00 has passed)',
    { raw: 'كل يوم الصبح', part_of_day: 'morning', recurrence: recurrence('daily') },
    series('FREQ=DAILY', '2027-01-11', clock(9), cairo('2027-01-11', '09:00')),
    'exact',
  ),
  r15Case(
    '«كل جمعة بعد الصلاة» is weekly on Friday at Dhuhr + 45, stored as a prayer anchor',
    { raw: 'كل جمعة بعد الصلاة', part_of_day: 'after_jumuah', recurrence: weekly(['fri']) },
    series(
      'FREQ=WEEKLY;BYDAY=FR',
      '2027-01-15',
      prayer('dhuhr', 'after', 45),
      cairo('2027-01-15', '12:43'),
    ),
    'exact',
  ),
  r15Case(
    '«كل يوم الساعة 8 بالليل» is daily at 20:00 from today',
    { raw: 'كل يوم الساعة 8 بالليل', recurrence: recurrence('daily') },
    series('FREQ=DAILY', SUN, clock(20), cairo(SUN, '20:00')),
    'exact',
  ),
  {
    rule: 'R15',
    title: '«كل يوم الساعة 8» keeps both readings and asks (R03 inside a recurrence)',
    now: SUN_10,
    spec: { raw: 'كل يوم الساعة 8', recurrence: recurrence('daily') },
    expected: {
      value: series('FREQ=DAILY', SUN, clock(20), cairo(SUN, '20:00')),
      confidence: 0.6,
      ambiguity: [
        { key: 'pm', value: series('FREQ=DAILY', SUN, clock(20), cairo(SUN, '20:00')) },
        {
          key: 'am',
          value: series('FREQ=DAILY', '2027-01-11', clock(8), cairo('2027-01-11', '08:00')),
        },
      ],
    },
  },
  r15Case(
    '«كل أسبوعين يوم سبت» is INTERVAL=2 with WKST, from this Saturday',
    { raw: 'كل أسبوعين يوم سبت', recurrence: weekly(['sat'], { interval: 2 }) },
    series('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA;WKST=SA', '2027-01-16', DAY, '2027-01-16'),
    'day',
  ),
  r15Case(
    'with `week_start` Sunday, «كل أسبوعين يوم اتنين» has WKST=SU',
    { raw: 'كل أسبوعين يوم اتنين', recurrence: weekly(['mon'], { interval: 2 }) },
    series('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;WKST=SU', '2027-01-11', DAY, '2027-01-11'),
    'day',
    { settings: { time_prefs: { week_start: 0 } } },
  ),
  r15Case(
    '«كل اتنين وخميس» is BYDAY=MO,TH',
    { raw: 'كل اتنين وخميس', recurrence: weekly(['thu', 'mon']) },
    series('FREQ=WEEKLY;BYDAY=MO,TH', '2027-01-11', DAY, '2027-01-11'),
    'day',
  ),
  r15Case(
    '«كل سنة يوم 25 يناير» is FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=25',
    {
      raw: 'كل سنة يوم 25 يناير',
      anchor: 'date',
      date: { day: 25, month: 1, year: null, calendar: 'gregorian' },
      recurrence: recurrence('yearly'),
    },
    series('FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=25', '2027-01-25', DAY, '2027-01-25'),
    'day',
  ),
  r15Case(
    '«كل يوم بعد الفجر» is daily at Fajr + 30, from tomorrow',
    { raw: 'كل يوم بعد الفجر', part_of_day: 'after_fajr', recurrence: recurrence('daily') },
    series('FREQ=DAILY', '2027-01-11', prayer('fajr', 'after', 30), cairo('2027-01-11', '05:20')),
    'exact',
  ),
  r15Case(
    '«فكرني كل يوم قبل المغرب» is Maghrib − 30, from today',
    {
      raw: 'كل يوم قبل المغرب',
      role: 'remind',
      part_of_day: 'before_maghrib',
      recurrence: recurrence('daily'),
    },
    series('FREQ=DAILY', SUN, prayer('maghrib', 'before', 30), cairo(SUN, '16:42')),
    'exact',
  ),
  r15Case(
    '«كل خميس نص الليل» is stored on Friday at 00:00',
    { raw: 'كل خميس نص الليل', part_of_day: 'midnight', recurrence: weekly(['thu']) },
    series('FREQ=WEEKLY;BYDAY=FR', '2027-01-15', clock(0), cairo('2027-01-15', '00:00')),
    'exact',
  ),
  r15Case(
    '«كل يوم» is FREQ=DAILY from today',
    { raw: 'كل يوم', recurrence: recurrence('daily') },
    series('FREQ=DAILY', SUN, DAY, SUN),
    'day',
  ),
  r15Case(
    '«كل حد الساعة 5» is weekly at 17:00 from today',
    { raw: 'كل حد الساعة 5', recurrence: weekly(['sun']) },
    series('FREQ=WEEKLY;BYDAY=SU', SUN, clock(17), cairo(SUN, '17:00')),
    'exact',
  ),
  r15Case(
    '«كل شهر» said on the 10th is BYMONTHDAY=10',
    { raw: 'كل شهر', recurrence: recurrence('monthly') },
    series('FREQ=MONTHLY;BYMONTHDAY=10', SUN, DAY, SUN),
    'day',
  ),
  r15Case(
    '«كل أسبوع» said Sunday is BYDAY=SU',
    { raw: 'كل أسبوع', recurrence: recurrence('weekly') },
    series('FREQ=WEEKLY;BYDAY=SU', SUN, DAY, SUN),
    'day',
  ),
  r15Case(
    '«كل 3 أيام» is FREQ=DAILY;INTERVAL=3',
    { raw: 'كل 3 أيام', recurrence: recurrence('daily', { interval: 3 }) },
    series('FREQ=DAILY;INTERVAL=3', SUN, DAY, SUN),
    'day',
  ),
  r15Case(
    '«من بكرة كل يوم الصبح» starts on Monday',
    {
      raw: 'من بكرة كل يوم الصبح',
      anchor: 'tomorrow',
      part_of_day: 'morning',
      recurrence: recurrence('daily'),
    },
    series('FREQ=DAILY', '2027-01-11', clock(9), cairo('2027-01-11', '09:00')),
    'exact',
  ),
  {
    rule: 'R15',
    title: 'a time log is never a series',
    now: SUN_10,
    spec: { raw: 'كل يوم', role: 'log', recurrence: recurrence('daily') },
    expected: { refused: 'not_implemented' },
  },
  {
    rule: 'R15',
    title: 'an interval below 1 is refused as unreadable',
    now: SUN_10,
    spec: { raw: 'كل يوم', recurrence: recurrence('daily', { interval: 0 }) },
    expected: { refused: 'invalid' },
  },
];

// ── R16 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const hijri = (
  raw: string,
  hijri_event: NonNullable<WhenSpec['hijri_event']>,
  fields: Partial<WhenSpec> = {},
): Partial<WhenSpec> => ({ raw, anchor: 'hijri_event', hijri_event, ...fields });

const r16Case = (
  title: string,
  spec: Partial<WhenSpec>,
  value: ResolvedValue,
  fields: Partial<TableCase> & { precision?: 'day' | 'week' } = {},
): TableCase => {
  const { precision = 'day', ...rest } = fields;
  return {
    rule: 'R16',
    title,
    now: SUN_10,
    spec,
    expected: { value, precision, calendar_unconfirmed: 'computed' },
    ...rest,
  };
};

const userRow = (fields: Partial<CalendarOverrideRow>): CalendarOverrideRow => ({
  id: 'owner-row',
  user_id: null,
  workspace_id: null,
  kind: 'public_holiday',
  name: '',
  name_alt: null,
  start_date: '',
  end_date: '',
  hijri_year: null,
  source: 'user',
  confirmed_at: null,
  updated_at: '2026-12-20T00:00:00Z',
  deleted_at: null,
  holiday_key: null,
  ...fields,
});

const SHIFTED_RAMADAN = userRow({
  kind: 'ramadan',
  name: 'رمضان',
  start_date: '2027-02-09',
  end_date: '2027-03-10',
  hijri_year: 1448,
});

const r16: TableCase[] = [
  r16Case(
    '«أول يوم رمضان» is 8 February 2027',
    hijri('أول يوم رمضان', 'ramadan_start'),
    date('2027-02-08'),
  ),
  r16Case(
    '«في رمضان» spans the month',
    hijri('في رمضان', 'ramadan'),
    range('2027-02-08', '2027-03-08'),
  ),
  r16Case(
    '«في العشر الأواخر» is the 21st of Ramadan to its end',
    hijri('في العشر الأواخر', 'ramadan_last_ten'),
    range('2027-02-28', '2027-03-08'),
  ),
  r16Case(
    '«آخر يوم رمضان» is its last day',
    hijri('آخر يوم رمضان', 'ramadan_end'),
    date('2027-03-08'),
  ),
  r16Case(
    '«قبل رمضان بأسبوع» is a week before its first day',
    hijri('قبل رمضان بأسبوع', 'ramadan', { relation: 'before', offset: offset({ weeks: -1 }) }),
    date('2027-02-01'),
  ),
  r16Case(
    '«قبل رمضان» is the day before it',
    hijri('قبل رمضان', 'ramadan', { relation: 'before' }),
    date('2027-02-07'),
  ),
  r16Case('«عيد الفطر» is its first day', hijri('عيد الفطر', 'eid_fitr'), date('2027-03-09')),
  r16Case('«عيد الأضحى» is its first day', hijri('عيد الأضحى', 'eid_adha'), date('2027-05-16')),
  r16Case(
    '«العيد» in January is the next Eid, al-Fitr (al-Adha is not within 60 days)',
    hijri('العيد', 'eid'),
    date('2027-03-09'),
    {},
  ),
  r16Case('«العيد» said in April is al-Adha', hijri('العيد', 'eid'), date('2027-05-16'), {
    now: cairo('2027-04-01', '10:00'),
  }),
  r16Case(
    '«العيد» said on the second day of al-Fitr is the next one to begin, al-Adha',
    hijri('العيد', 'eid'),
    date('2027-05-16'),
    {
      now: cairo('2027-03-10', '10:00'),
    },
  ),
  r16Case(
    '«بعد العيد» is the day after al-Fitr ends, a loose week',
    hijri('بعد العيد', 'eid', { relation: 'after' }),
    date('2027-03-12'),
    {
      precision: 'week',
    },
  ),
  r16Case(
    '«بعد عيد الأضحى» is the day after it ends',
    hijri('بعد عيد الأضحى', 'eid_adha', { relation: 'after' }),
    date('2027-05-20'),
    {
      precision: 'week',
    },
  ),
  r16Case(
    '«بعد العيد بيومين» is two days after it ends, precision day',
    hijri('بعد العيد بيومين', 'eid_fitr', { relation: 'after', offset: offset({ days: 2 }) }),
    date('2027-03-13'),
  ),
  r16Case(
    '«لحد العيد» is its first day',
    hijri('لحد العيد', 'eid_fitr', { relation: 'by' }),
    date('2027-03-09'),
  ),
  r16Case(
    '«قبل العيد» is the day before al-Fitr',
    hijri('قبل العيد', 'eid_fitr', { relation: 'before' }),
    date('2027-03-08'),
  ),
  r16Case(
    '«في رمضان» said during Ramadan is the running one',
    hijri('في رمضان', 'ramadan'),
    range('2027-02-08', '2027-03-08'),
    {
      now: cairo('2027-02-20', '10:00'),
    },
  ),
  r16Case(
    '«أول يوم رمضان» said during Ramadan is next year’s',
    hijri('أول يوم رمضان', 'ramadan_start'),
    date('2028-01-28'),
    {
      now: cairo('2027-02-20', '10:00'),
    },
  ),
  r16Case(
    '«في رمضان» said in December 2027 is Ramadan 1449',
    hijri('في رمضان', 'ramadan'),
    range('2028-01-28', '2028-02-25'),
    {
      now: cairo('2027-12-01', '10:00'),
    },
  ),
  r16Case(
    '«عيد الفطر» said in March 2027 after it is 1449’s',
    hijri('عيد الفطر', 'eid_fitr'),
    date('2028-02-26'),
    {
      now: cairo('2027-03-20', '10:00'),
    },
  ),
  r16Case(
    '«من أول رمضان لحد العيد» runs to the first day of the Eid',
    hijri('من أول رمضان لحد العيد', 'ramadan_start', {
      relation: 'range',
      range_end: point({ raw: 'العيد', anchor: 'hijri_event', hijri_event: 'eid' }),
    }),
    range('2027-02-08', '2027-03-09'),
  ),
  {
    rule: 'R16',
    title: '[AC9] an owner-shifted Ramadan (one day later) wins, and needs no confirmation',
    now: SUN_10,
    spec: hijri('أول يوم رمضان', 'ramadan_start'),
    settings: { overrides: [SHIFTED_RAMADAN] },
    expected: { value: date('2027-02-09'), precision: 'day', calendar_unconfirmed: null },
  },
  {
    rule: 'R16',
    title:
      '[AC9] the shifted Ramadan holds with religious features off (understanding is never gated)',
    now: SUN_10,
    spec: hijri('أول يوم رمضان', 'ramadan_start'),
    settings: { overrides: [SHIFTED_RAMADAN], time_prefs: { religious_features_enabled: false } },
    expected: { value: date('2027-02-09') },
  },
  {
    rule: 'R16',
    title: 'a clock time on a Hijri event is that time on its day (R03: 5 is 17:00)',
    now: SUN_10,
    spec: hijri('أول يوم رمضان الساعة 5', 'ramadan_start', {
      time: { hour: 5, minute: 0, clock: '12h_spoken' },
    }),
    expected: { value: at('2027-02-08', '17:00'), precision: 'exact', rule: 'R16' },
  },
  {
    rule: 'R16',
    title: 'the hour of a Hijri event is read from the words when the model left `time` empty',
    now: SUN_10,
    spec: hijri('أول يوم رمضان الساعة 5', 'ramadan_start'),
    expected: { value: at('2027-02-08', '17:00'), precision: 'exact', rule: 'R16' },
  },
];

// ── R17 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const RAMADAN_MON = '2027-02-15';
const ramadanPart = (
  title: string,
  raw: string,
  part_of_day: NonNullable<WhenSpec['part_of_day']>,
  value: string,
  confidence: number,
  fields: Partial<TableCase> & { window?: [string, string] } = {},
): TableCase => {
  const { window, ...rest } = fields;
  return {
    rule: 'R17',
    title,
    now: cairo(RAMADAN_MON, '10:00'),
    spec: { raw, part_of_day },
    expected: {
      value: instant(value),
      precision: 'exact',
      confidence,
      ...(window ? { window: { start: window[0], end: window[1] } } : {}),
    },
    ...rest,
  };
};
const ram = (time: string) => cairo(RAMADAN_MON, time);

const r17: TableCase[] = [
  ramadanPart(
    '«بعد الفطار» in Ramadan is Maghrib + 45',
    'بعد الفطار',
    'after_iftar',
    ram('17:57'),
    1,
    {
      window: [ram('17:12'), ram('18:35')],
    },
  ),
  ramadanPart('«قبل الفطار» is Maghrib − 60', 'قبل الفطار', 'before_iftar', ram('16:12'), 1, {
    window: [ram('16:12'), ram('17:12')],
  }),
  ramadanPart('«الفطار» is Maghrib', 'الفطار', 'iftar', ram('17:12'), 1),
  ramadanPart('«بعد التراويح» is Isha + 90', 'بعد التراويح', 'after_taraweeh', ram('20:05'), 1),
  ramadanPart(
    '«التراويح» is Isha, the window running 90 min',
    'التراويح',
    'taraweeh',
    ram('18:35'),
    1,
    {
      window: [ram('18:35'), ram('20:05')],
    },
  ),
  ramadanPart(
    '«السحور» said 10:00 is the next one, Fajr − 60 tomorrow',
    'السحور',
    'suhoor',
    cairo('2027-02-16', '03:50'),
    1,
    {
      window: [cairo('2027-02-16', '03:50'), cairo('2027-02-16', '04:50')],
    },
  ),
  ramadanPart('«السحور» said 01:00 is tonight’s, 03:50', 'السحور', 'suhoor', ram('03:50'), 1, {
    now: ram('01:00'),
  }),
  ramadanPart(
    '«بعد الفطار» outside Ramadan still resolves, confidence 0.6',
    'بعد الفطار',
    'after_iftar',
    cairo(SUN, '17:57'),
    0.6,
    {
      now: SUN_10,
    },
  ),
  ramadanPart(
    '«السحور» outside Ramadan resolves with confidence 0.6',
    'السحور',
    'suhoor',
    cairo('2027-01-11', '03:50'),
    0.6,
    {
      now: SUN_10,
    },
  ),
  ramadanPart(
    '«التراويح» outside Ramadan resolves with confidence 0.6',
    'التراويح',
    'taraweeh',
    cairo(SUN, '18:35'),
    0.6,
    {
      now: SUN_10,
    },
  ),
  ramadanPart(
    '«التراويح» on the eve of Ramadan is the first one (confidence 1)',
    'التراويح',
    'taraweeh',
    cairo('2027-02-07', '18:35'),
    1,
    {
      now: cairo('2027-02-07', '10:00'),
    },
  ),
  ramadanPart(
    '«التراويح» on Ramadan’s last day, the eve of the Eid, is outside it (0.6)',
    'التراويح',
    'taraweeh',
    cairo('2027-03-08', '18:35'),
    0.6,
    {
      now: cairo('2027-03-08', '10:00'),
    },
  ),
  ramadanPart(
    '«بعد الفطار» on the first day of the Eid is outside Ramadan (0.6)',
    'بعد الفطار',
    'after_iftar',
    cairo('2027-03-09', '17:57'),
    0.6,
    {
      now: cairo('2027-03-09', '10:00'),
    },
  ),
  {
    rule: 'R17',
    title: '«بكرة بعد الفطار» said in Ramadan is tomorrow at Maghrib + 45',
    now: cairo('2027-02-14', '10:00'),
    spec: { raw: 'بكرة بعد الفطار', anchor: 'tomorrow', part_of_day: 'after_iftar' },
    expected: { value: at(RAMADAN_MON, '17:57'), confidence: 1 },
  },
  {
    rule: 'R17',
    title: '«أول يوم رمضان بعد الفطار» is 8 February at 17:57',
    now: SUN_10,
    spec: hijri('أول يوم رمضان بعد الفطار', 'ramadan_start', { part_of_day: 'after_iftar' }),
    expected: { value: at('2027-02-08', '17:57'), confidence: 1, calendar_unconfirmed: 'computed' },
  },
  {
    rule: 'R17',
    title: '«كل يوم السحور» is a daily prayer anchor at Fajr − 60 (R15)',
    now: cairo(RAMADAN_MON, '10:00'),
    spec: { raw: 'كل يوم السحور', part_of_day: 'suhoor', recurrence: recurrence('daily') },
    expected: {
      rule: 'R15',
      value: series(
        'FREQ=DAILY',
        '2027-02-16',
        prayer('fajr', 'before', 60),
        cairo('2027-02-16', '03:50'),
      ),
      confidence: 1,
    },
  },
];

// ── R18 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Code-switched and Franco phrases resolve by the row their meaning belongs to, after F2.2 rendering. */
const r18 = (
  title: string,
  rule: TableCase['rule'],
  spec: Partial<WhenSpec>,
  value: ResolvedValue,
  fields: Partial<TableCase> = {},
): TableCase => ({
  rule: 'R18',
  title,
  now: SUN_10,
  spec,
  expected: { value, rule },
  ...fields,
});

const r18s: TableCase[] = [
  r18('«bokra» is tomorrow (R01)', 'R01', { raw: 'bokra', anchor: 'tomorrow' }, date('2027-01-11')),
  r18(
    '«ba3d bokra» is the day after (R01)',
    'R01',
    { raw: 'ba3d bokra', anchor: 'day_after_tomorrow' },
    date('2027-01-12'),
  ),
  r18(
    '«tomorrow at 5» is Monday 17:00 (R01, R03)',
    'R01',
    { raw: 'tomorrow at 5', anchor: 'tomorrow' },
    at('2027-01-11', '17:00'),
  ),
  r18(
    '«bokra 3 el sob7» is Monday 03:00 (R01)',
    'R01',
    { raw: 'bokra 3 el sob7', anchor: 'tomorrow', part_of_day: 'morning' },
    at('2027-01-11', '03:00'),
  ),
  r18(
    '«el sobh» is 09:00 (R02)',
    'R02',
    { raw: 'el sobh', part_of_day: 'morning' },
    at(SUN, '09:00'),
    { now: cairo(SUN, '08:00') },
  ),
  r18(
    '«ba3d el dohr» is Dhuhr + 30 (R02)',
    'R02',
    { raw: 'ba3d el dohr', part_of_day: 'afternoon' },
    at(SUN, '12:28'),
  ),
  r18('«el 3asr» is Asr (R02)', 'R02', { raw: 'el 3asr', part_of_day: 'asr' }, at(SUN, '14:50')),
  r18(
    '«b3d el maghrib» is Maghrib + 30 (R02)',
    'R02',
    { raw: 'b3d el maghrib', part_of_day: 'after_maghrib' },
    at(SUN, '17:42'),
  ),
  r18('«el sa3a 5» is 17:00 (R03)', 'R03', { raw: 'el sa3a 5' }, at(SUN, '17:00')),
  r18(
    '«sa3a sab3a ella rob3» is 18:45 (R03)',
    'R03',
    { raw: 'sa3a sab3a ella rob3' },
    at(SUN, '18:45'),
  ),
  r18('«at 8 pm» is 20:00 (R03)', 'R03', { raw: 'at 8 pm' }, at(SUN, '20:00')),
  r18('«5:30 pm» is 17:30 (R03)', 'R03', { raw: '5:30 pm' }, at(SUN, '17:30')),
  r18(
    '«kaman sa3teen» is two hours on (R04)',
    'R04',
    { raw: 'kaman sa3teen', anchor: 'now', offset: offset({ hours: 2 }) },
    at(SUN, '12:00'),
  ),
  r18(
    '«in two hours» is two hours on (R04)',
    'R04',
    { raw: 'in two hours', anchor: 'now', offset: offset({ hours: 2 }) },
    at(SUN, '12:00'),
  ),
  r18(
    '«Thursday» is the next Thursday (R06)',
    'R06',
    { raw: 'Thursday', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' },
    date('2027-01-14'),
  ),
  r18(
    '«Sunday الجاية» said Sunday is next week’s (R07)',
    'R07',
    { raw: 'Sunday الجاية', anchor: 'weekday', weekday: 'sun', qualifier: 'next' },
    date('2027-01-17'),
  ),
  r18(
    '«next Sunday» said Sunday is next week’s (R07)',
    'R07',
    { raw: 'next Sunday', anchor: 'weekday', weekday: 'sun', qualifier: 'next' },
    date('2027-01-17'),
  ),
  {
    rule: 'R18',
    title: '«el khamis el gay» said Wednesday asks which Thursday (R07)',
    now: cairo('2027-01-13', '10:00'),
    spec: { raw: 'el khamis el gay', anchor: 'weekday', weekday: 'thu', qualifier: 'next' },
    expected: {
      rule: 'R07',
      value: date('2027-01-21'),
      ambiguity: [
        { key: 'nearer', value: date('2027-01-14') },
        { key: 'later', value: date('2027-01-21') },
      ],
    },
  },
  r18(
    '«el esbo3 el gay» is due next Friday (R08)',
    'R08',
    { raw: 'el esbo3 el gay', anchor: 'week', qualifier: 'next' },
    date('2027-01-22'),
  ),
  r18(
    '«next week» is due next Friday (R08)',
    'R08',
    { raw: 'next week', anchor: 'week', qualifier: 'next' },
    date('2027-01-22'),
  ),
  r18(
    '«akher el esbo3» is Friday (R09)',
    'R09',
    { raw: 'akher el esbo3', anchor: 'week', qualifier: 'plain', week_part: 'end' },
    date('2027-01-15'),
  ),
  r18(
    '«end of the month» is the 31st (R11)',
    'R11',
    { raw: 'end of the month', anchor: 'month', qualifier: 'plain', month_part: 'end' },
    date('2027-01-31'),
  ),
  r18(
    '«every Sunday» is weekly on Sunday (R15)',
    'R15',
    { raw: 'every Sunday', recurrence: recurrence('weekly', { byday: ['sun'] }) },
    series('FREQ=WEEKLY;BYDAY=SU', SUN, DAY, SUN),
  ),
  r18(
    '«after Eid» is the day after al-Fitr (R16)',
    'R16',
    hijri('after Eid', 'eid', { relation: 'after' }),
    date('2027-03-12'),
  ),
  r18(
    '«ba3d el fetar» in Ramadan is Maghrib + 45 (R17)',
    'R17',
    { raw: 'ba3d el fetar', part_of_day: 'after_iftar' },
    at(RAMADAN_MON, '17:57'),
    {
      now: cairo(RAMADAN_MON, '10:00'),
    },
  ),
];

// ── R21 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const r21Case = (
  title: string,
  holiday: NonNullable<TableCase['holiday']>,
  value: ResolvedValue,
  fields: Partial<TableCase> & { unconfirmed?: 'curated' | 'computed' | null } = {},
): TableCase => {
  const { unconfirmed = 'curated', ...rest } = fields;
  return {
    rule: 'R21',
    title,
    now: SUN_10,
    holiday,
    expected: { value, precision: 'day', calendar_unconfirmed: unconfirmed, ambiguity: null },
    ...rest,
  };
};

const OCTOBER_MOVED = userRow({
  name: 'عيد القوات المسلحة',
  name_alt: 'Armed Forces Day',
  holiday_key: 'armed_forces_day',
  start_date: '2027-10-07',
  end_date: '2027-10-07',
});

const r21: TableCase[] = [
  r21Case(
    '«يوم شم النسيم» is the Monday after Coptic Easter, 3 May 2027',
    { holiday: 'sham_el_nessim', relation: 'on' },
    date('2027-05-03'),
  ),
  r21Case(
    '[AC12] «بعد شم النسيم» is the next day',
    { holiday: 'sham_el_nessim', relation: 'after' },
    date('2027-05-04'),
  ),
  r21Case(
    '«لحد شم النسيم» is the day itself',
    { holiday: 'sham_el_nessim', relation: 'by' },
    date('2027-05-03'),
  ),
  r21Case(
    '«قبل إجازة 6 أكتوبر» is 5 October',
    { holiday: 'armed_forces_day', relation: 'before' },
    date('2027-10-05'),
  ),
  r21Case(
    '«إجازة 25 يناير» said 10 January is this year’s',
    { holiday: 'january_25', relation: 'on' },
    date('2027-01-25'),
  ),
  r21Case(
    '«إجازة 25 يناير» said 26 January is next year’s',
    { holiday: 'january_25', relation: 'on' },
    date('2028-01-25'),
    {
      now: cairo('2027-01-26', '10:00'),
    },
  ),
  r21Case('«عيد العمال» is 1 May', { holiday: 'labour_day', relation: 'on' }, date('2027-05-01')),
  r21Case('«30 يونيو» is 30 June', { holiday: 'june_30', relation: 'on' }, date('2027-06-30')),
  r21Case(
    '«عيد الميلاد» said 10 January 2027 is next year’s 7 January',
    { holiday: 'coptic_christmas', relation: 'on' },
    date('2028-01-07'),
  ),
  r21Case(
    '«وقفة عرفات» comes from the Hijri calendar',
    { holiday: 'arafat', relation: 'on' },
    date('2027-05-15'),
    { unconfirmed: 'computed' },
  ),
  r21Case(
    '«المولد النبوي» comes from the Hijri calendar',
    { holiday: 'mawlid', relation: 'on' },
    date('2027-08-14'),
    { unconfirmed: 'computed' },
  ),
  r21Case(
    '«رأس السنة الهجرية» comes from the Hijri calendar',
    { holiday: 'hijri_new_year', relation: 'on' },
    date('2027-06-06'),
    { unconfirmed: 'computed' },
  ),
  r21Case(
    '«إجازة عيد الفطر» is the Eid row of R16',
    { holiday: 'eid_fitr', relation: 'on' },
    date('2027-03-09'),
    { unconfirmed: 'computed' },
  ),
  r21Case(
    '[AC12] a decree move confirmed by the owner wins',
    { holiday: 'armed_forces_day', relation: 'on' },
    date('2027-10-07'),
    {
      unconfirmed: null,
      settings: { overrides: [OCTOBER_MOVED] },
    },
  ),
  r21Case(
    '«بعد الإجازة» said 10 January is the first workday after 25 January',
    { holiday: null, relation: 'after' },
    date('2027-01-26'),
  ),
  r21Case(
    '«الإجازة» said 10 January is 25 January (15 days off, nothing to ask)',
    { holiday: null, relation: 'on' },
    date('2027-01-25'),
  ),
  r21Case(
    '«بعد الإجازة» after Arafat and al-Adha is the day after the whole block',
    { holiday: null, relation: 'after' },
    date('2027-05-20'),
    { now: cairo('2027-05-14', '10:00'), unconfirmed: 'computed' },
  ),
  r21Case(
    '«بعد الإجازة» skips the days a Saturday–Wednesday workspace does not work',
    { holiday: null, relation: 'after' },
    date('2027-05-22'),
    {
      now: cairo('2027-05-14', '10:00'),
      unconfirmed: 'computed',
      settings: { workspace: { work_days: [6, 0, 1, 2, 3], work_hours: null } },
    },
  ),
  {
    rule: 'R21',
    title: '«الإجازة» said 20 April asks: three holidays start within 14 days',
    now: cairo('2027-04-20', '10:00'),
    holiday: { holiday: null, relation: 'on' },
    expected: {
      value: date('2027-04-25'),
      confidence: 0.5,
      ambiguity: [
        { key: 'sinai_liberation', value: date('2027-04-25') },
        { key: 'labour_day', value: date('2027-05-01') },
        { key: 'sham_el_nessim', value: date('2027-05-03') },
      ],
    },
  },
];

export const CASES_R15_R21: readonly TableCase[] = [...r15, ...r16, ...r17, ...r18s, ...r21];
