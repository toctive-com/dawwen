// SPDX-License-Identifier: AGPL-3.0-only
// F2.4 table rows R01–R05: day words and the rollover (D-037, D-114), parts of the day (R02), bare hours (R03),
// durations from now (R04) and «آخر النهار» (R05, D-097).
// The reference week, Saturday-first (D-036): Sat 2027-01-09 … Fri 2027-01-15, Cairo at UTC+2. The table prayer times
// (harness.ts): Fajr 04:50, sunrise 06:20, Dhuhr 11:58, Asr 14:50, Maghrib 17:12, Isha 18:35.
import type { WhenSpec } from '../when-spec.js';
import { date, instant, offset, type TableCase } from './harness.js';

/** A wall-clock time in Cairo in winter. */
const cairo = (day: string, time: string) => `${day}T${time}:00+02:00`;
const at = (day: string, time: string) => instant(cairo(day, time));

const WEEK = [
  ['Sat', '2027-01-09'],
  ['Sun', '2027-01-10'],
  ['Mon', '2027-01-11'],
  ['Tue', '2027-01-12'],
  ['Wed', '2027-01-13'],
  ['Thu', '2027-01-14'],
  ['Fri', '2027-01-15'],
] as const;
/** The day after each day of `WEEK`, and the one after that. */
const NEXT: Readonly<Record<string, readonly [string, string]>> = {
  '2027-01-09': ['2027-01-10', '2027-01-11'],
  '2027-01-10': ['2027-01-11', '2027-01-12'],
  '2027-01-11': ['2027-01-12', '2027-01-13'],
  '2027-01-12': ['2027-01-13', '2027-01-14'],
  '2027-01-13': ['2027-01-14', '2027-01-15'],
  '2027-01-14': ['2027-01-15', '2027-01-16'],
  '2027-01-15': ['2027-01-16', '2027-01-17'],
};

const SUN = '2027-01-10';
const WED = '2027-01-13';
const SUN_10 = cairo(SUN, '10:00');
const WED_0130 = cairo(WED, '01:30');
const MIDNIGHT_ROLLOVER = { time_prefs: { day_rollover: 'midnight' } };

const r01: TableCase[] = [
  ...WEEK.flatMap(([name, day]): TableCase[] => {
    const [next, afterNext] = NEXT[day] as readonly [string, string];
    const now = cairo(day, '10:00');
    const plain = { precision: 'day', rollover_applied: false } as const;
    return [
      {
        rule: 'R01',
        title: `«النهارده» said ${name} 10:00 is that day`,
        now,
        spec: { raw: 'النهارده', anchor: 'today' },
        expected: { value: date(day), ...plain },
      },
      {
        rule: 'R01',
        title: `«بكرة» said ${name} 10:00 is the next day`,
        now,
        spec: { raw: 'بكرة', anchor: 'tomorrow' },
        expected: { value: date(next), ...plain },
      },
      {
        rule: 'R01',
        title: `«بعد بكرة» said ${name} 10:00 is two days on`,
        now,
        spec: { raw: 'بعد بكرة', anchor: 'day_after_tomorrow' },
        expected: { value: date(afterNext), ...plain },
      },
    ];
  }),
  {
    rule: 'R01',
    title: '«امبارح» said Sunday is Saturday',
    now: SUN_10,
    spec: { raw: 'امبارح', anchor: 'yesterday', role: 'log' },
    expected: { value: date('2027-01-09'), precision: 'day' },
  },
  {
    rule: 'R01',
    title: '[AC5] «بكرة» said Wed 01:30 before Fajr is Wednesday, with the rollover',
    now: WED_0130,
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date(WED), precision: 'day', rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '«بعد بكرة» said Wed 01:30 before Fajr is Thursday',
    now: WED_0130,
    spec: { raw: 'بعد بكرة', anchor: 'day_after_tomorrow' },
    expected: { value: date('2027-01-14'), rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '«امبارح» said Wed 01:30 before Fajr is Monday (the user-day is still Tuesday)',
    now: WED_0130,
    spec: { raw: 'امبارح', anchor: 'yesterday', role: 'log' },
    expected: { value: date('2027-01-11'), rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '[AC5a] «لازم أخلص ده النهارده» said Wed 01:30 is due at Fajr 04:50, not Tue 23:59',
    now: WED_0130,
    spec: { raw: 'النهارده', anchor: 'today' },
    expected: { value: at(WED, '04:50'), precision: 'day', rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '«النهارده بالكتير» said Wed 01:30 is due at the rollover too (D-114)',
    now: WED_0130,
    spec: { raw: 'النهارده بالكتير', anchor: 'today', relation: 'by' },
    expected: { value: at(WED, '04:50'), precision: 'day', rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '[AC5a] with `day_rollover = midnight`, «النهارده» said Wed 01:30 is Wednesday',
    now: WED_0130,
    spec: { raw: 'النهارده', anchor: 'today' },
    settings: MIDNIGHT_ROLLOVER,
    expected: { value: date(WED), precision: 'day', rollover_applied: false },
  },
  {
    rule: 'R01',
    title: 'with `day_rollover = midnight`, «بكرة» said Wed 01:30 is Thursday',
    now: WED_0130,
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    settings: MIDNIGHT_ROLLOVER,
    expected: { value: date('2027-01-14'), rollover_applied: false },
  },
  {
    rule: 'R01',
    title: '«بكرة» said Wed 04:49, a minute before Fajr, is still Wednesday',
    now: cairo(WED, '04:49'),
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date(WED), rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '«بكرة» said Wed 04:50, at Fajr, is Thursday',
    now: cairo(WED, '04:50'),
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date('2027-01-14'), rollover_applied: false },
  },
  {
    rule: 'R01',
    title: '«بكرة» said Sat 01:00 before Fajr is Saturday',
    now: cairo('2027-01-09', '01:00'),
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date('2027-01-09'), rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '«النهارده الساعة 11» said Wed 01:30 is the next 11:00, Wednesday morning',
    now: WED_0130,
    spec: { raw: 'النهارده الساعة 11', anchor: 'today' },
    expected: { value: at(WED, '11:00'), precision: 'exact', rollover_applied: false },
  },
  {
    rule: 'R01',
    title: '«بكرة الصبح» said Wed 01:30 is Wednesday 09:00',
    now: WED_0130,
    spec: { raw: 'بكرة الصبح', anchor: 'tomorrow', part_of_day: 'morning' },
    expected: { value: at(WED, '09:00'), rule: 'R02', rollover_applied: true },
  },
  {
    rule: 'R01',
    title: '«بكرة الساعة 5» said Sunday is Monday 17:00',
    now: SUN_10,
    spec: { raw: 'بكرة الساعة 5', anchor: 'tomorrow' },
    expected: { value: at('2027-01-11', '17:00'), precision: 'exact' },
  },
  {
    rule: 'R01',
    title: '«بعد بكرة» said Sunday 23:00 is Tuesday',
    now: cairo(SUN, '23:00'),
    spec: { raw: 'بعد بكرة', anchor: 'day_after_tomorrow' },
    expected: { value: date('2027-01-12') },
  },
  {
    rule: 'R01',
    title: '«عندي ميتنج بكرة» (a start) is Monday',
    now: SUN_10,
    spec: { raw: 'بكرة', anchor: 'tomorrow', role: 'start' },
    expected: { value: date('2027-01-11'), precision: 'day' },
  },
  {
    rule: 'R01',
    title: '«بكرة» in Dubai is the next day of the Dubai calendar',
    now: '2027-01-10T23:30:00+04:00',
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    settings: { zone: 'Asia/Dubai' },
    expected: { value: date('2027-01-11') },
  },
  {
    rule: 'R01',
    title: '«النهارده» said Sat 02:00 before Fajr is due at Saturday Fajr',
    now: cairo('2027-01-09', '02:00'),
    spec: { raw: 'النهارده', anchor: 'today' },
    expected: { value: at('2027-01-09', '04:50'), rollover_applied: true },
  },
];

const SUN_0030 = cairo(SUN, '00:30');
const part = (
  title: string,
  raw: string,
  part_of_day: WhenSpec['part_of_day'],
  value: string,
  window?: [string, string],
  role: 'due' | 'start' | 'remind' = 'due',
): TableCase => ({
  rule: 'R02',
  title,
  now: SUN_0030,
  spec: { raw, part_of_day, role },
  expected: {
    value: instant(value),
    precision: 'exact',
    ...(window ? { window: { start: window[0], end: window[1] } } : {}),
  },
});
const sun = (time: string) => cairo(SUN, time);

const r02: TableCase[] = [
  part(
    '«الصبح بدري» is Fajr, the window running to 07:30',
    'الصبح بدري',
    'early_morning',
    sun('04:50'),
    [sun('04:50'), sun('07:30')],
  ),
  part('«الصبح» is 09:00', 'الصبح', 'morning', sun('09:00')),
  part('«الضهر» (noon) is Dhuhr', 'الضهر', 'noon', sun('11:58')),
  part('«الضهر» (the prayer) is Dhuhr', 'الضهر', 'dhuhr', sun('11:58')),
  part(
    '[AC4] «بعد الضهر» with Dhuhr 11:58 is 12:28, the window running to Asr',
    'بعد الضهر',
    'afternoon',
    sun('12:28'),
    [sun('11:58'), sun('14:50')],
  ),
  part(
    '«بعد الضهر» read as after Dhuhr is the same 12:28',
    'بعد الضهر',
    'after_dhuhr',
    sun('12:28'),
    [sun('11:58'), sun('14:50')],
  ),
  part('«العصر» is Asr', 'العصر', 'asr', sun('14:50')),
  part(
    '«بعد العصر» is Asr + 30, the window running to Maghrib',
    'بعد العصر',
    'after_asr',
    sun('15:20'),
    [sun('14:50'), sun('17:12')],
  ),
  part('«المغرب» is Maghrib', 'المغرب', 'maghrib', sun('17:12')),
  part('«المسا» is Maghrib', 'المسا', 'evening', sun('17:12')),
  part(
    '«بعد المغرب» is Maghrib + 30, the window running to Isha',
    'بعد المغرب',
    'after_maghrib',
    sun('17:42'),
    [sun('17:12'), sun('18:35')],
  ),
  part('«العشا» is Isha', 'العشا', 'isha', sun('18:35')),
  part(
    '«بعد العشا» is Isha + 30, the window running to midnight',
    'بعد العشا',
    'after_isha',
    sun('19:05'),
    [sun('18:35'), cairo('2027-01-11', '00:00')],
  ),
  part('«بالليل» is 21:00', 'بالليل', 'night', sun('21:00')),
  part('«آخر الليل» is 23:30', 'آخر الليل', 'late_night', sun('23:30')),
  part(
    '«نص الليل» is 00:00 of the next date',
    'نص الليل',
    'midnight',
    cairo('2027-01-11', '00:00'),
  ),
  part('«الفجر» is Fajr', 'الفجر', 'fajr', sun('04:50')),
  part(
    '«بعد الفجر» is Fajr + 30, the window running to sunrise',
    'بعد الفجر',
    'after_fajr',
    sun('05:20'),
    [sun('04:50'), sun('06:20')],
  ),
  part(
    '«قبل المغرب» as a deadline is the Maghrib adhan',
    'قبل المغرب',
    'before_maghrib',
    sun('17:12'),
  ),
  part(
    '«فكرني قبل المغرب» is 30 min before the adhan',
    'قبل المغرب',
    'before_maghrib',
    sun('16:42'),
    [sun('16:42'), sun('17:12')],
    'remind',
  ),
  part(
    '«قبل الضهر» as a start is 30 min before Dhuhr',
    'قبل الضهر',
    'before_dhuhr',
    sun('11:28'),
    undefined,
    'start',
  ),
  part(
    '«قبل العصر» as a reminder is 14:20',
    'قبل العصر',
    'before_asr',
    sun('14:20'),
    undefined,
    'remind',
  ),
  part(
    '«قبل العشا» as a reminder is 18:05',
    'قبل العشا',
    'before_isha',
    sun('18:05'),
    undefined,
    'remind',
  ),
  part('«قبل الفجر» as a deadline is the Fajr adhan', 'قبل الفجر', 'before_fajr', sun('04:50')),
  part(
    '«صلاة الجمعة» said Sunday is Friday Dhuhr',
    'صلاة الجمعة',
    'jumuah',
    cairo('2027-01-15', '11:58'),
  ),
  part(
    '«بعد صلاة الجمعة» said Sunday is Friday Dhuhr + 45',
    'بعد صلاة الجمعة',
    'after_jumuah',
    cairo('2027-01-15', '12:43'),
    [cairo('2027-01-15', '11:58'), cairo('2027-01-15', '14:50')],
  ),
  {
    rule: 'R02',
    title: '«الضهر» said at 13:00, after Dhuhr, is tomorrow’s',
    now: sun('13:00'),
    spec: { raw: 'الضهر', part_of_day: 'dhuhr' },
    expected: { value: at('2027-01-11', '11:58') },
  },
  {
    rule: 'R02',
    title: '«بعد الضهر» said at 13:00 is tomorrow 12:28',
    now: sun('13:00'),
    spec: { raw: 'بعد الضهر', part_of_day: 'afternoon' },
    expected: { value: at('2027-01-11', '12:28') },
  },
  {
    rule: 'R02',
    title: '«المغرب» said at 13:00 is today’s',
    now: sun('13:00'),
    spec: { raw: 'المغرب', part_of_day: 'maghrib' },
    expected: { value: at(SUN, '17:12') },
  },
  {
    rule: 'R02',
    title: '«بكرة بعد الضهر» said Sunday is Monday 12:28',
    now: SUN_10,
    spec: { raw: 'بكرة بعد الضهر', anchor: 'tomorrow', part_of_day: 'afternoon' },
    expected: { value: at('2027-01-11', '12:28') },
  },
  {
    rule: 'R02',
    title: '«الخميس المغرب» said Sunday is Thursday Maghrib',
    now: SUN_10,
    spec: {
      raw: 'الخميس المغرب',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
      part_of_day: 'maghrib',
    },
    expected: { value: at('2027-01-14', '17:12') },
  },
  {
    rule: 'R02',
    title: '«بعد العصر بساعة» is Asr + 1 h',
    now: SUN_10,
    spec: { raw: 'بعد العصر بساعة', part_of_day: 'asr', offset: offset({ hours: 1 }) },
    expected: { value: at(SUN, '15:50') },
  },
  {
    rule: 'R02',
    title: '«بعد صلاة الجمعة» said Friday 13:00 is today’s, 12:43 having passed: next Friday',
    now: cairo('2027-01-15', '13:00'),
    spec: { raw: 'بعد صلاة الجمعة', part_of_day: 'after_jumuah' },
    expected: { value: at('2027-01-22', '12:43') },
  },
];

const clockCase = (
  title: string,
  raw: string,
  value: string,
  fields: Partial<TableCase> = {},
): TableCase => ({
  rule: 'R03',
  title,
  now: SUN_10,
  spec: { raw },
  expected: { value: instant(value), precision: 'exact', ambiguity: null, confidence: 1 },
  ...fields,
});

const r03: TableCase[] = [
  clockCase('«الساعة 1» is 13:00', 'الساعة 1', sun('13:00')),
  clockCase('«الساعة 2» is 14:00', 'الساعة 2', sun('14:00')),
  clockCase('«الساعة 3» is 15:00', 'الساعة 3', sun('15:00')),
  clockCase('«الساعة 4» is 16:00', 'الساعة 4', sun('16:00')),
  clockCase('«الساعة 5» is 17:00', 'الساعة 5', sun('17:00')),
  clockCase('«الساعة 6» is 18:00', 'الساعة 6', sun('18:00')),
  clockCase('«الساعة 12» is noon', 'الساعة 12', sun('12:00')),
  clockCase('Eastern digits: «الساعة ٥» is 17:00', 'الساعة ٥', sun('17:00')),
  clockCase(
    '«الساعة 7» said 10:00 is 19:00 (07:00 tomorrow is 21 h away)',
    'الساعة 7',
    sun('19:00'),
  ),
  clockCase('«الساعة 8» said 10:00 is 20:00', 'الساعة 8', sun('20:00')),
  clockCase('«الساعة 9» said 10:00 is 21:00', 'الساعة 9', sun('21:00')),
  clockCase('«ستة إلا ربع» is 17:45', 'ستة إلا ربع', sun('17:45')),
  clockCase('«اتنين ونص» is 14:30', 'اتنين ونص', sun('14:30')),
  clockCase('«تلاتة وربع» is 15:15', 'تلاتة وربع', sun('15:15')),
  clockCase('«خمسة وتلت» is 17:20', 'خمسة وتلت', sun('17:20')),
  clockCase('«8 الصبح» said 10:00 is tomorrow 08:00', '8 الصبح', cairo('2027-01-11', '08:00')),
  clockCase('«الساعة 10 بالليل» is 22:00', 'الساعة 10 بالليل', sun('22:00')),
  clockCase(
    '«الساعة 2 بالليل» is 02:00 after midnight',
    'الساعة 2 بالليل',
    cairo('2027-01-11', '02:00'),
  ),
  clockCase('«الساعة 12 بالليل» is midnight', 'الساعة 12 بالليل', cairo('2027-01-11', '00:00')),
  clockCase('«الساعة 5 العصر» is 17:00', 'الساعة 5 العصر', sun('17:00')),
  clockCase('«17:30» is 17:30', '17:30', sun('17:30')),
  clockCase('«الساعة 8» said 23:00 is 08:00 tomorrow', 'الساعة 8', cairo('2027-01-11', '08:00'), {
    now: sun('23:00'),
  }),
  clockCase('«الساعة 12» said 13:00 is tomorrow noon', 'الساعة 12', cairo('2027-01-11', '12:00'), {
    now: sun('13:00'),
  }),
  {
    rule: 'R03',
    title: '«الساعة 11» said 10:00 asks: 11:00 or 23:00, both within 18 h',
    now: SUN_10,
    spec: { raw: 'الساعة 11' },
    expected: {
      value: at(SUN, '11:00'),
      confidence: 0.6,
      ambiguity: [
        { key: 'am', value: at(SUN, '11:00') },
        { key: 'pm', value: at(SUN, '23:00') },
      ],
    },
  },
  {
    rule: 'R03',
    title: '«الساعة 9» said 05:00 asks: 09:00 or 21:00, the nearer is the default',
    now: sun('05:00'),
    spec: { raw: 'الساعة 9' },
    expected: {
      value: at(SUN, '09:00'),
      confidence: 0.6,
      ambiguity: [
        { key: 'am', value: at(SUN, '09:00') },
        { key: 'pm', value: at(SUN, '21:00') },
      ],
    },
  },
  {
    rule: 'R03',
    title: 'under `bare_hour_policy = ask`, «الساعة 8» always asks',
    now: SUN_10,
    spec: { raw: 'الساعة 8' },
    settings: { time_prefs: { bare_hour_policy: 'ask' } },
    expected: {
      value: at(SUN, '20:00'),
      confidence: 0.6,
      ambiguity: [
        { key: 'pm', value: at(SUN, '20:00') },
        { key: 'am', value: at('2027-01-11', '08:00') },
      ],
    },
  },
  clockCase('under `ask`, «الساعة 5» has one reading', 'الساعة 5', sun('17:00'), {
    settings: { time_prefs: { bare_hour_policy: 'ask' } },
  }),
  clockCase('a time log «قعدت الساعة 9» said 16:00 is 09:00 that day', 'الساعة 9', sun('09:00'), {
    now: sun('16:00'),
    spec: { raw: 'الساعة 9', role: 'log' },
  }),
  clockCase(
    'the model’s time alone (`raw` without digits) is read as a spoken hour',
    'ساعة العصرية',
    sun('16:00'),
    {
      spec: { raw: 'ساعة العصرية', time: { hour: 4, minute: 0, clock: '12h_spoken' } },
    },
  ),
];

const r04 = (
  title: string,
  raw: string,
  fields: Parameters<typeof offset>[0],
  value: string,
  now = SUN_10,
  extra: Partial<Extract<TableCase['expected'], { value?: unknown }>> = {},
): TableCase => ({
  rule: 'R04',
  title,
  now,
  spec: { raw, anchor: 'now', offset: offset(fields) },
  expected: { value: instant(value), precision: 'exact', ...extra },
});

const r04s: TableCase[] = [
  r04('«كمان ساعتين» is now + 2 h', 'كمان ساعتين', { hours: 2 }, sun('12:00')),
  r04('«بعد نص ساعة» is now + 30 min', 'بعد نص ساعة', { minutes: 30 }, sun('10:30')),
  r04('«كمان ربع ساعة» is now + 15 min', 'كمان ربع ساعة', { minutes: 15 }, sun('10:15')),
  r04('«كمان ساعة ونص» is now + 90 min', 'كمان ساعة ونص', { hours: 1, minutes: 30 }, sun('11:30')),
  r04('«بعد 10 دقايق» is now + 10 min', 'بعد 10 دقايق', { minutes: 10 }, sun('10:10')),
  r04(
    '«بعد يومين» keeps the wall-clock time',
    'بعد يومين',
    { days: 2 },
    cairo('2027-01-12', '10:00'),
  ),
  r04(
    '«بعد أسبوع» is a week on, same time',
    'بعد أسبوع',
    { weeks: 1 },
    cairo('2027-01-17', '10:00'),
  ),
  r04('«بعد شهر» is a month on, same time', 'بعد شهر', { months: 1 }, cairo('2027-02-10', '10:00')),
  r04(
    'the seconds of now are kept',
    'كمان ساعتين',
    { hours: 2 },
    '2027-01-10T12:00:30+02:00',
    '2027-01-10T10:00:30+02:00',
  ),
  r04(
    '«كمان ساعة» at 23:30 crosses midnight',
    'كمان ساعة',
    { hours: 1 },
    cairo('2027-01-11', '00:30'),
    sun('23:30'),
  ),
  r04(
    '«كمان ساعة» across the spring-forward gap is one elapsed hour',
    'كمان ساعة',
    { hours: 1 },
    '2027-04-30T01:30:00+03:00',
    '2027-04-29T23:30:00+02:00',
  ),
  r04(
    '«بعد يومين» across the spring change keeps 10:00 on the wall',
    'بعد يومين',
    { days: 2 },
    '2027-05-01T10:00:00+03:00',
    '2027-04-29T10:00:00+02:00',
  ),
  r04(
    '«كمان ساعة» at the autumn change is one elapsed hour (the wall shows 22:30 twice)',
    'كمان ساعة',
    { hours: 1 },
    '2027-10-28T22:30:00+02:00',
    '2027-10-28T22:30:00+03:00',
  ),
  r04(
    '«بعد يومين» across the autumn change keeps 10:00 on the wall',
    'بعد يومين',
    { days: 2 },
    '2027-10-30T10:00:00+02:00',
    '2027-10-28T10:00:00+03:00',
  ),
  r04(
    '«بعد شهر» from 31 January is 28 February',
    'بعد شهر',
    { months: 1 },
    cairo('2027-02-28', '10:00'),
    cairo('2027-01-31', '10:00'),
  ),
];

const r05: TableCase[] = [
  {
    rule: 'R05',
    title: '[AC11] «آخر النهار» is the end of the default work hours, 21:00',
    now: SUN_10,
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    expected: { value: at(SUN, '21:00'), precision: 'exact' },
  },
  {
    rule: 'R05',
    title: '[AC13] a workspace with work hours 10:00–18:00 ends at 18:00',
    now: SUN_10,
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    settings: {
      workspace: {
        work_days: null,
        work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '10:00', end: '18:00' }],
      },
    },
    expected: { value: at(SUN, '18:00') },
  },
  {
    rule: 'R05',
    title: '«آخر النهار» said at 22:00, the work hours over, is tomorrow 21:00',
    now: sun('22:00'),
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    expected: { value: at('2027-01-11', '21:00') },
  },
  {
    rule: 'R05',
    title: '«آخر النهار» said at 21:00 exactly is today 21:00',
    now: sun('21:00'),
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    expected: { value: at(SUN, '21:00') },
  },
  {
    rule: 'R05',
    title: '«بكرة آخر النهار» is Monday 21:00',
    now: SUN_10,
    spec: { raw: 'بكرة آخر النهار', anchor: 'tomorrow', part_of_day: 'work_end' },
    expected: { value: at('2027-01-11', '21:00') },
  },
  {
    rule: 'R05',
    title: '«الخميس آخر النهار» is Thursday 21:00',
    now: SUN_10,
    spec: {
      raw: 'الخميس آخر النهار',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
      part_of_day: 'work_end',
    },
    expected: { value: at('2027-01-14', '21:00') },
  },
  {
    rule: 'R05',
    title: 'per-weekday hours: Thursday ending 13:00 gives 13:00',
    now: cairo('2027-01-14', '10:00'),
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    settings: {
      time_prefs: {
        work_hours: [
          { days: [6, 0, 1, 2, 3, 5], start: '09:00', end: '17:00' },
          { days: [4], start: '09:00', end: '13:00' },
        ],
      },
    },
    expected: { value: at('2027-01-14', '13:00') },
  },
  {
    rule: 'R05',
    title: 'a shift of 18:00–02:00 ends at 02:00 the next date',
    now: sun('20:00'),
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    settings: {
      time_prefs: { work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '02:00' }] },
    },
    expected: { value: at('2027-01-11', '02:00') },
  },
  {
    rule: 'R05',
    title: 'said 01:00 inside an 18:00–02:00 shift, it is the shift still running',
    now: cairo('2027-01-11', '01:00'),
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    settings: {
      time_prefs: { work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '02:00' }] },
    },
    expected: { value: at('2027-01-11', '02:00') },
  },
  {
    rule: 'R05',
    title: 'the tenant default stays 21:00 beside a workspace override elsewhere (AC13)',
    now: cairo('2027-01-12', '10:00'),
    spec: { raw: 'آخر النهار', part_of_day: 'work_end' },
    settings: { workspace: { work_days: null, work_hours: null } },
    expected: { value: at('2027-01-12', '21:00') },
  },
];

export const CASES_R01_R05: readonly TableCase[] = [...r01, ...r02, ...r03, ...r04s, ...r05];
