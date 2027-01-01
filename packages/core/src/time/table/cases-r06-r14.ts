// SPDX-License-Identifier: AGPL-3.0-only
// F2.4 table rows R06–R14: weekdays (R06, R07), weeks by `week_start` and the effective `work_days` (R08–R10, D-036,
// D-097, D-098), month parts (R11), «قبل» (R12), «لحد» (R13) and ranges (R14).
// R12 and R13 are relations applied to a day that another row names: their resolution carries that row (R06 for
// «قبل الخميس», R08 for «قبل الأسبوع الجاي»), so those cases state it.
// The reference week, Saturday-first: Sat 2027-01-09 … Fri 2027-01-15; next week Sat 01-16 … Fri 01-22.
import type { WhenSpec, WhenWeekday } from '../when-spec.js';
import { date, instant, point, range, type Settings, type TableCase } from './harness.js';

const cairo = (day: string, time: string) => `${day}T${time}:00+02:00`;
const at = (day: string, time: string) => instant(cairo(day, time));

const SAT = '2027-01-09';
const SUN = '2027-01-10';
const MON = '2027-01-11';
const TUE = '2027-01-12';
const WED = '2027-01-13';
const THU = '2027-01-14';
const FRI = '2027-01-15';
const WEEK = [
  ['Sat', SAT],
  ['Sun', SUN],
  ['Mon', MON],
  ['Tue', TUE],
  ['Wed', WED],
  ['Thu', THU],
  ['Fri', FRI],
] as const;
const SUN_10 = cairo(SUN, '10:00');

const weekday = (
  weekdayName: WhenWeekday,
  qualifier: WhenSpec['qualifier'],
  raw: string,
  fields: Partial<WhenSpec> = {},
): Partial<WhenSpec> => ({ raw, anchor: 'weekday', weekday: weekdayName, qualifier, ...fields });

const SUN_TO_THU: Settings = { workspace: { work_days: [0, 1, 2, 3, 4], work_hours: null } };
const SAT_TO_THU: Settings = { workspace: { work_days: [6, 0, 1, 2, 3, 4], work_hours: null } };

const r06: TableCase[] = [
  ...(
    [
      ['sat', 'السبت', '2027-01-16'],
      ['sun', 'الحد', SUN],
      ['mon', 'الاتنين', MON],
      ['tue', 'التلات', TUE],
      ['wed', 'الأربع', WED],
      ['thu', 'الخميس', THU],
      ['fri', 'الجمعة', FRI],
    ] as const
  ).map(([name, raw, day]): TableCase => ({
    rule: 'R06',
    title: `«${raw}» said Sunday is the next one, today included: ${day}`,
    now: SUN_10,
    spec: weekday(name, 'plain', raw),
    expected: { value: date(day), precision: 'day', confidence: 1, ambiguity: null },
  })),
  {
    rule: 'R06',
    title: '«الخميس ده» said Sunday is this Thursday',
    now: SUN_10,
    spec: weekday('thu', 'this', 'الخميس ده'),
    expected: { value: date(THU) },
  },
  {
    rule: 'R06',
    title: '«يوم الخميس» said Thursday is today',
    now: cairo(THU, '10:00'),
    spec: weekday('thu', 'plain', 'يوم الخميس'),
    expected: { value: date(THU) },
  },
  {
    rule: 'R06',
    title: '«الخميس» said Friday is next week’s',
    now: cairo(FRI, '10:00'),
    spec: weekday('thu', 'plain', 'الخميس'),
    expected: { value: date('2027-01-21') },
  },
  {
    rule: 'R06',
    title: '«الخميس 11 الصبح» said Thursday at noon is next Thursday (today’s time has passed)',
    now: cairo(THU, '12:00'),
    spec: weekday('thu', 'plain', 'الخميس 11 الصبح'),
    expected: { value: at('2027-01-21', '11:00'), precision: 'exact', rule: 'R06' },
  },
  {
    rule: 'R06',
    title: '«الخميس الساعة 5» said Thursday 10:00 is today 17:00',
    now: cairo(THU, '10:00'),
    spec: weekday('thu', 'plain', 'الخميس الساعة 5'),
    expected: { value: at(THU, '17:00'), precision: 'exact' },
  },
  {
    rule: 'R06',
    title: '«الخميس اللي فات» said Sunday is last Thursday',
    now: SUN_10,
    spec: weekday('thu', 'last', 'الخميس اللي فات', { role: 'log' }),
    expected: { value: date('2027-01-07') },
  },
  {
    rule: 'R06',
    title: '«الخميس اللي فات» said Thursday is a week back',
    now: cairo(THU, '10:00'),
    spec: weekday('thu', 'last', 'الخميس اللي فات', { role: 'log' }),
    expected: { value: date('2027-01-07') },
  },
  {
    rule: 'R06',
    title: '«عندي ميتنج الحد» (a start) said Saturday is tomorrow',
    now: cairo(SAT, '10:00'),
    spec: weekday('sun', 'plain', 'الحد', { role: 'start' }),
    expected: { value: date(SUN) },
  },
];

/** «الخميس الجاي» said on each day of the week: three or more days ahead it is that Thursday. */
const NEXT_THURSDAY: readonly [string, string, string | null][] = [
  [SAT, THU, null],
  [SUN, THU, null],
  [MON, THU, null],
  // Within two days: ask, the later one is the default (confidence 0.5).
  [TUE, '2027-01-21', THU],
  [WED, '2027-01-21', THU],
  // «الجاي» is never today.
  [THU, '2027-01-21', null],
  [FRI, '2027-01-21', null],
];

const r07: TableCase[] = [
  ...NEXT_THURSDAY.map(([day, value, nearer]): TableCase => {
    const name = WEEK.find(([, d]) => d === day)?.[0] ?? day;
    return {
      rule: 'R07',
      title: nearer
        ? `${day === WED ? '[AC3] ' : ''}«الخميس الجاي» said ${name} asks which Thursday, the later by default`
        : `«الخميس الجاي» said ${name} is ${value}`,
      now: cairo(day, '10:00'),
      spec: weekday('thu', 'next', 'الخميس الجاي'),
      expected: nearer
        ? {
            value: date(value),
            precision: 'day',
            confidence: 0.5,
            ambiguity: [
              { key: 'nearer', value: date(nearer) },
              { key: 'later', value: date(value) },
            ],
          }
        : { value: date(value), precision: 'day', confidence: 1, ambiguity: null },
    };
  }),
  {
    rule: 'R07',
    title: '«الخميس اللي جاي» is read like «الخميس الجاي»',
    now: cairo(MON, '10:00'),
    spec: weekday('thu', 'next', 'الخميس اللي جاي'),
    expected: { value: date(THU), ambiguity: null },
  },
  {
    rule: 'R07',
    title: '«الجمعة الجاية» said Wednesday asks between the two Fridays',
    now: cairo(WED, '10:00'),
    spec: weekday('fri', 'next', 'الجمعة الجاية'),
    expected: {
      value: date('2027-01-22'),
      confidence: 0.5,
      ambiguity: [
        { key: 'nearer', value: date(FRI) },
        { key: 'later', value: date('2027-01-22') },
      ],
    },
  },
  {
    rule: 'R07',
    title: '«السبت الجاي» said Thursday asks between the two Saturdays',
    now: cairo(THU, '10:00'),
    spec: weekday('sat', 'next', 'السبت الجاي'),
    expected: {
      value: date('2027-01-23'),
      ambiguity: [
        { key: 'nearer', value: date('2027-01-16') },
        { key: 'later', value: date('2027-01-23') },
      ],
    },
  },
  {
    rule: 'R07',
    title: '«الجمعة الجاية» said Saturday is six days on',
    now: cairo(SAT, '10:00'),
    spec: weekday('fri', 'next', 'الجمعة الجاية'),
    expected: { value: date(FRI), ambiguity: null },
  },
  {
    rule: 'R07',
    title: '«الخميس اللي بعد الجاي» said Sunday is the Thursday after this one',
    now: SUN_10,
    spec: weekday('thu', 'after_next', 'الخميس اللي بعد الجاي'),
    expected: { value: date('2027-01-21'), ambiguity: null },
  },
  {
    rule: 'R07',
    title: '«الخميس الجاي الساعة 5» said Wednesday asks with the time on both days',
    now: cairo(WED, '10:00'),
    spec: weekday('thu', 'next', 'الخميس الجاي الساعة 5'),
    expected: {
      value: at('2027-01-21', '17:00'),
      precision: 'exact',
      confidence: 0.5,
      ambiguity: [
        { key: 'nearer', value: at(THU, '17:00') },
        { key: 'later', value: at('2027-01-21', '17:00') },
      ],
    },
  },
];

const week = (raw: string, qualifier: WhenSpec['qualifier'], fields: Partial<WhenSpec> = {}) => ({
  raw,
  anchor: 'week' as const,
  qualifier,
  ...fields,
});

const r08: TableCase[] = [
  ...WEEK.map(([name, day]): TableCase => ({
    rule: 'R08',
    title: `${name === 'Tue' ? '[AC11] ' : ''}a task «الأسبوع الجاي» said ${name} is due next Friday (D-098)`,
    now: cairo(day, '10:00'),
    spec: week('الأسبوع الجاي', 'next'),
    expected: { value: date('2027-01-22'), precision: 'week' },
  })),
  {
    rule: 'R08',
    title: 'a task «الأسبوع ده» said Sunday is due this Friday',
    now: SUN_10,
    spec: week('الأسبوع ده', 'this'),
    expected: { value: date(FRI), precision: 'week' },
  },
  {
    rule: 'R08',
    title: 'a task «الأسبوع ده» said Friday is due today',
    now: cairo(FRI, '10:00'),
    spec: week('الأسبوع ده', 'this'),
    expected: { value: date(FRI) },
  },
  {
    rule: 'R08',
    title: 'a meeting «الأسبوع الجاي» spans next Saturday to Friday',
    now: SUN_10,
    spec: week('الأسبوع الجاي', 'next', { role: 'start' }),
    expected: { value: range('2027-01-16', '2027-01-22'), precision: 'week' },
  },
  {
    rule: 'R08',
    title: 'with `week_start` Sunday, next week runs Sunday to Saturday and is due Saturday',
    now: SUN_10,
    spec: week('الأسبوع الجاي', 'next'),
    settings: { time_prefs: { week_start: 0 } },
    expected: { value: date('2027-01-23') },
  },
  {
    rule: 'R08',
    title: 'a workspace working Sunday–Thursday is due next Thursday',
    now: SUN_10,
    spec: week('الأسبوع الجاي', 'next'),
    settings: SUN_TO_THU,
    expected: { value: date('2027-01-21') },
  },
  {
    rule: 'R08',
    title: '«الأسبوع اللي بعد الجاي» is due the Friday after next',
    now: SUN_10,
    spec: week('الأسبوع اللي بعد الجاي', 'after_next'),
    expected: { value: date('2027-01-29') },
  },
  {
    rule: 'R08',
    title: 'a log «الأسبوع اللي فات» spans last Saturday to Friday',
    now: SUN_10,
    spec: week('الأسبوع اللي فات', 'last', { role: 'log' }),
    expected: { value: range('2027-01-02', '2027-01-08') },
  },
];

const weekEnd = (raw = 'آخر الأسبوع') => week(raw, 'plain', { week_part: 'end' as const });

const r09: TableCase[] = [
  {
    rule: 'R09',
    title: '[AC2] «آخر الأسبوع» said Sunday 10:00 is Friday, precision week',
    now: SUN_10,
    spec: weekEnd(),
    expected: { value: date(FRI), precision: 'week' },
  },
  {
    rule: 'R09',
    title: '«آخر الأسبوع» said Saturday is Friday',
    now: cairo(SAT, '10:00'),
    spec: weekEnd(),
    expected: { value: date(FRI) },
  },
  {
    rule: 'R09',
    title: '«آخر الأسبوع» said Thursday is Friday',
    now: cairo(THU, '10:00'),
    spec: weekEnd(),
    expected: { value: date(FRI) },
  },
  {
    rule: 'R09',
    title: '«آخر الأسبوع» said Friday in work hours is today',
    now: cairo(FRI, '10:00'),
    spec: weekEnd(),
    expected: { value: date(FRI) },
  },
  {
    rule: 'R09',
    title: '«آخر الأسبوع» said Friday after work hours is next Friday',
    now: cairo(FRI, '21:30'),
    spec: weekEnd(),
    expected: { value: date('2027-01-22') },
  },
  {
    rule: 'R09',
    title: '«آخر الأسبوع» said Friday at 21:00, as the work hours end, is next Friday',
    now: cairo(FRI, '21:00'),
    spec: weekEnd(),
    expected: { value: date('2027-01-22') },
  },
  {
    rule: 'R09',
    title: '[AC2] a workspace without Friday makes it Thursday',
    now: SUN_10,
    spec: weekEnd(),
    settings: SAT_TO_THU,
    expected: { value: date(THU) },
  },
  {
    rule: 'R09',
    title: 'Sunday–Thursday 09:00–17:00, said Thursday 18:00, is next Thursday',
    now: cairo(THU, '18:00'),
    spec: weekEnd(),
    settings: {
      workspace: {
        work_days: [0, 1, 2, 3, 4],
        work_hours: [{ days: [0, 1, 2, 3, 4], start: '09:00', end: '17:00' }],
      },
    },
    expected: { value: date('2027-01-21') },
  },
  {
    rule: 'R09',
    title: '`work_days` with gaps (Sun, Tue, Thu) ends the week on Thursday',
    now: SUN_10,
    spec: weekEnd(),
    settings: { workspace: { work_days: [0, 2, 4], work_hours: null } },
    expected: { value: date(THU) },
  },
  {
    rule: 'R09',
    title: '«آخر الأسبوع الجاي» is next Friday',
    now: SUN_10,
    spec: week('آخر الأسبوع الجاي', 'next', { week_part: 'end' }),
    expected: { value: date('2027-01-22') },
  },
];

const nextWeekStart = (raw = 'أول الأسبوع الجاي') =>
  week(raw, 'next', { week_part: 'start' as const });

const r10: TableCase[] = [
  ...(
    [
      ['Sat', SAT],
      ['Sun', SUN],
      ['Tue', TUE],
      ['Fri', FRI],
    ] as const
  ).map(([name, day]): TableCase => ({
    rule: 'R10',
    title: `«أول الأسبوع الجاي» said ${name} is next Saturday`,
    now: cairo(day, '10:00'),
    spec: nextWeekStart(),
    expected: { value: date('2027-01-16'), precision: 'week' },
  })),
  {
    rule: 'R10',
    title: 'a workspace working Sunday–Thursday starts next week on Sunday',
    now: SUN_10,
    spec: nextWeekStart(),
    settings: SUN_TO_THU,
    expected: { value: date('2027-01-17') },
  },
  {
    rule: 'R10',
    title: 'with `week_start` Sunday, next week starts on Sunday',
    now: SUN_10,
    spec: nextWeekStart(),
    settings: { time_prefs: { week_start: 0 } },
    expected: { value: date('2027-01-17') },
  },
  {
    rule: 'R10',
    title: '`work_days` with gaps (Mon, Wed) starts next week on Monday',
    now: SUN_10,
    spec: nextWeekStart(),
    settings: { workspace: { work_days: [1, 3], work_hours: null } },
    expected: { value: date('2027-01-18') },
  },
  {
    rule: 'R10',
    title: '«أول الأسبوع» said Saturday is today',
    now: cairo(SAT, '10:00'),
    spec: week('أول الأسبوع', 'plain', { week_part: 'start' }),
    expected: { value: date(SAT) },
  },
  {
    rule: 'R10',
    title: '«أول الأسبوع» said Sunday, its first day past, is next Saturday',
    now: SUN_10,
    spec: week('أول الأسبوع', 'plain', { week_part: 'start' }),
    expected: { value: date('2027-01-16') },
  },
];

const month = (
  raw: string,
  qualifier: WhenSpec['qualifier'],
  month_part: WhenSpec['month_part'],
  fields: Partial<WhenSpec> = {},
) => ({ raw, anchor: 'month' as const, qualifier, month_part, ...fields });
const r11Case = (
  title: string,
  now: string,
  spec: Partial<WhenSpec>,
  value: string,
  precision: 'day' | 'month' = 'day',
): TableCase => ({
  rule: 'R11',
  title,
  now: cairo(now, '10:00'),
  spec,
  expected: { value: date(value), precision },
});

const END = month('آخر الشهر', 'plain', 'end');
const NEXT_START = month('أول الشهر الجاي', 'next', 'start');
const MID = month('نص الشهر', 'plain', 'mid');

const r11: TableCase[] = [
  r11Case('«آخر الشهر» in January is the 31st', SUN, END, '2027-01-31'),
  r11Case('«آخر الشهر» in February 2027 is the 28th', '2027-02-10', END, '2027-02-28'),
  r11Case('«آخر الشهر» in February 2028 (leap) is the 29th', '2028-02-10', END, '2028-02-29'),
  r11Case('«آخر الشهر» in April is the 30th', '2027-04-10', END, '2027-04-30'),
  r11Case('«آخر الشهر» in December is the 31st', '2027-12-10', END, '2027-12-31'),
  r11Case('«آخر الشهر» said on the 31st is today', '2027-01-31', END, '2027-01-31'),
  r11Case('«أول الشهر الجاي» in January is 1 February', SUN, NEXT_START, '2027-02-01'),
  r11Case('«أول الشهر الجاي» in December is 1 January', '2027-12-15', NEXT_START, '2028-01-01'),
  r11Case(
    '«أول الشهر الجاي» said on the 31st is the next day',
    '2027-01-31',
    NEXT_START,
    '2027-02-01',
  ),
  r11Case('«نص الشهر» said on the 10th is the 15th', SUN, MID, '2027-01-15'),
  r11Case('«نص الشهر» said on the 20th is next month’s 15th', '2027-01-20', MID, '2027-02-15'),
  r11Case(
    '«أول الشهر» said on the 20th is next month’s 1st',
    '2027-01-20',
    month('أول الشهر', 'plain', 'start'),
    '2027-02-01',
  ),
  r11Case(
    '«أول الشهر» said on the 1st is today',
    '2027-01-01',
    month('أول الشهر', 'plain', 'start'),
    '2027-01-01',
  ),
  r11Case(
    '«آخر الشهر الجاي» in January is 28 February',
    SUN,
    month('آخر الشهر الجاي', 'next', 'end'),
    '2027-02-28',
  ),
  r11Case(
    '«نص الشهر الجاي» is the 15th of next month',
    SUN,
    month('نص الشهر الجاي', 'next', 'mid'),
    '2027-02-15',
  ),
  r11Case(
    '[edge] «آخر فبراير»-style end of a leap February from January',
    '2028-01-20',
    month('آخر الشهر الجاي', 'next', 'end'),
    '2028-02-29',
  ),
  r11Case(
    'a task «الشهر الجاي» is due its last day, precision month',
    SUN,
    month('الشهر الجاي', 'next', null),
    '2027-02-28',
    'month',
  ),
  {
    rule: 'R11',
    title: 'a start «الشهر الجاي» spans the month',
    now: SUN_10,
    spec: month('الشهر الجاي', 'next', null, { role: 'start' }),
    expected: { value: range('2027-02-01', '2027-02-28'), precision: 'month' },
  },
];

const before = (spec: Partial<WhenSpec>): Partial<WhenSpec> => ({ ...spec, relation: 'before' });

const r12: TableCase[] = [
  {
    rule: 'R12',
    title: '«قبل الخميس» said Sunday is due Wednesday (لحد الأربع)',
    now: SUN_10,
    spec: before(weekday('thu', 'plain', 'قبل الخميس')),
    expected: { value: date(WED), precision: 'day', rule: 'R06' },
  },
  {
    rule: 'R12',
    title: '«قبل الخميس» said Wednesday is today',
    now: cairo(WED, '10:00'),
    spec: before(weekday('thu', 'plain', 'قبل الخميس')),
    expected: { value: date(WED), rule: 'R06' },
  },
  {
    rule: 'R12',
    title: '«قبل الخميس» said Thursday is next Wednesday, not yesterday',
    now: cairo(THU, '10:00'),
    spec: before(weekday('thu', 'plain', 'قبل الخميس')),
    expected: { value: date('2027-01-20'), rule: 'R06' },
  },
  {
    rule: 'R12',
    title: '«قبل الخميس» said Friday is next Wednesday',
    now: cairo(FRI, '10:00'),
    spec: before(weekday('thu', 'plain', 'قبل الخميس')),
    expected: { value: date('2027-01-20'), rule: 'R06' },
  },
  {
    rule: 'R12',
    title: '«قبل الجمعة» said Sunday is Thursday',
    now: SUN_10,
    spec: before(weekday('fri', 'plain', 'قبل الجمعة')),
    expected: { value: date(THU), rule: 'R06' },
  },
  {
    rule: 'R12',
    title: '«قبل الأسبوع الجاي» said Tuesday is this Friday',
    now: cairo(TUE, '10:00'),
    spec: before(week('قبل الأسبوع الجاي', 'next')),
    expected: { value: date(FRI), precision: 'day', rule: 'R08' },
  },
  {
    rule: 'R12',
    title: '«قبل بكرة» said Sunday is today',
    now: SUN_10,
    spec: before({ raw: 'قبل بكرة', anchor: 'tomorrow' }),
    expected: { value: date(SUN), rule: 'R01' },
  },
  {
    rule: 'R12',
    title: '«قبل بكرة» said Wed 01:30 before Fajr is due at the rollover, never in the past',
    now: cairo(WED, '01:30'),
    spec: before({ raw: 'قبل بكرة', anchor: 'tomorrow' }),
    expected: { value: at(WED, '04:50'), precision: 'day', rule: 'R01' },
  },
  {
    rule: 'R12',
    title: '«قبل أول الشهر الجاي» is the last day of this month',
    now: SUN_10,
    spec: before(month('قبل أول الشهر الجاي', 'next', 'start')),
    expected: { value: date('2027-01-31'), rule: 'R11' },
  },
  {
    rule: 'R12',
    title: '«قبل الخميس الجاي» said Wednesday asks between the two Wednesdays',
    now: cairo(WED, '10:00'),
    spec: before(weekday('thu', 'next', 'قبل الخميس الجاي')),
    expected: {
      value: date('2027-01-20'),
      rule: 'R07',
      ambiguity: [
        { key: 'nearer', value: date(WED) },
        { key: 'later', value: date('2027-01-20') },
      ],
    },
  },
  {
    rule: 'R12',
    title: '«قبل بكرة الساعة 5» is that instant',
    now: SUN_10,
    spec: before({ raw: 'قبل بكرة الساعة 5', anchor: 'tomorrow' }),
    expected: { value: at(MON, '17:00'), rule: 'R01' },
  },
];

const by = (spec: Partial<WhenSpec>): Partial<WhenSpec> => ({ ...spec, relation: 'by' });

const r13: TableCase[] = [
  {
    rule: 'R13',
    title: '«لحد الخميس» said Sunday is Thursday inclusive',
    now: SUN_10,
    spec: by(weekday('thu', 'plain', 'لحد الخميس')),
    expected: { value: date(THU), precision: 'day', rule: 'R06' },
  },
  {
    rule: 'R13',
    title: '«يوم الخميس بالكتير» said Sunday is Thursday',
    now: SUN_10,
    spec: by(weekday('thu', 'plain', 'يوم الخميس بالكتير')),
    expected: { value: date(THU), rule: 'R06' },
  },
  {
    rule: 'R13',
    title: '«لحد الخميس» said Thursday is today',
    now: cairo(THU, '10:00'),
    spec: by(weekday('thu', 'plain', 'لحد الخميس')),
    expected: { value: date(THU), rule: 'R06' },
  },
  {
    rule: 'R13',
    title: '«لحد بكرة» is tomorrow',
    now: SUN_10,
    spec: by({ raw: 'لحد بكرة', anchor: 'tomorrow' }),
    expected: { value: date(MON), rule: 'R01' },
  },
  {
    rule: 'R13',
    title: '«لحد آخر الأسبوع» is Friday',
    now: SUN_10,
    spec: by(weekEnd('لحد آخر الأسبوع')),
    expected: { value: date(FRI), rule: 'R09' },
  },
  {
    rule: 'R13',
    title: '«لحد الأسبوع الجاي» is next week’s last workday',
    now: SUN_10,
    spec: by(week('لحد الأسبوع الجاي', 'next')),
    expected: { value: date('2027-01-22'), precision: 'week', rule: 'R08' },
  },
  {
    rule: 'R13',
    title: '«الشهر ده بالكتير» is the last day of the month',
    now: SUN_10,
    spec: by(month('الشهر ده بالكتير', 'this', null)),
    expected: { value: date('2027-01-31'), precision: 'month', rule: 'R11' },
  },
  {
    rule: 'R13',
    title: '«بعد الخميس» is the day after it',
    now: SUN_10,
    spec: { ...weekday('thu', 'plain', 'بعد الخميس'), relation: 'after' },
    expected: { value: date(FRI), rule: 'R06' },
  },
  {
    rule: 'R13',
    title: '«لحد النهارده» said Wed 01:30 before Fajr ends at the rollover (D-114)',
    now: cairo(WED, '01:30'),
    spec: by({ raw: 'لحد النهارده', anchor: 'today' }),
    expected: { value: at(WED, '04:50'), rule: 'R01', rollover_applied: true },
  },
  {
    rule: 'R13',
    title: '«لحد الخميس الجاي» said Wednesday asks which Thursday',
    now: cairo(WED, '10:00'),
    spec: by(weekday('thu', 'next', 'لحد الخميس الجاي')),
    expected: {
      value: date('2027-01-21'),
      rule: 'R07',
      ambiguity: [
        { key: 'nearer', value: date(THU) },
        { key: 'later', value: date('2027-01-21') },
      ],
    },
  },
];

const rangeSpec = (spec: Partial<WhenSpec>, end: Parameters<typeof point>[0] | null) => ({
  ...spec,
  relation: 'range' as const,
  range_end: end === null ? null : point(end),
});

const r14: TableCase[] = [
  {
    rule: 'R14',
    title: '«من الحد للخميس» said Tuesday is next Sunday to Thursday',
    now: cairo(TUE, '10:00'),
    spec: rangeSpec(weekday('sun', 'plain', 'من الحد للخميس'), {
      raw: 'الخميس',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
    }),
    expected: { value: range('2027-01-17', '2027-01-21'), precision: 'day' },
  },
  {
    rule: 'R14',
    title: '«من الحد للخميس» said Saturday is this Sunday to Thursday',
    now: cairo(SAT, '10:00'),
    spec: rangeSpec(weekday('sun', 'plain', 'من الحد للخميس'), {
      raw: 'الخميس',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
    }),
    expected: { value: range(SUN, THU) },
  },
  {
    rule: 'R14',
    title: '«من الحد للخميس» said Sunday starts today',
    now: SUN_10,
    spec: rangeSpec(weekday('sun', 'plain', 'من الحد للخميس'), {
      raw: 'الخميس',
      anchor: 'weekday',
      weekday: 'thu',
      qualifier: 'plain',
    }),
    expected: { value: range(SUN, THU) },
  },
  {
    rule: 'R14',
    title: '«من الخميس للسبت» crosses the week boundary',
    now: SUN_10,
    spec: rangeSpec(weekday('thu', 'plain', 'من الخميس للسبت'), {
      raw: 'السبت',
      anchor: 'weekday',
      weekday: 'sat',
      qualifier: 'plain',
    }),
    expected: { value: range(THU, '2027-01-16') },
  },
  {
    rule: 'R14',
    title: '«من بكرة لبعد بكرة» is Monday to Tuesday',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من بكرة لبعد بكرة', anchor: 'tomorrow' },
      { raw: 'بعد بكرة', anchor: 'day_after_tomorrow' },
    ),
    expected: { value: range(MON, TUE) },
  },
  {
    rule: 'R14',
    title: '«من النهارده للخميس» is today to Thursday',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من النهارده للخميس', anchor: 'today' },
      { raw: 'الخميس', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' },
    ),
    expected: { value: range(SUN, THU) },
  },
  {
    rule: 'R14',
    title: '«من 3 لـ 5» is 15:00–17:00 today',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من 3 لـ 5', time: { hour: 3, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 5, minute: 0, clock: '12h_spoken' } },
    ),
    expected: { value: range(cairo(SUN, '15:00'), cairo(SUN, '17:00')), precision: 'exact' },
  },
  {
    rule: 'R14',
    title: '«من 3 لـ 5» said 18:00 is tomorrow’s',
    now: cairo(SUN, '18:00'),
    spec: rangeSpec(
      { raw: 'من 3 لـ 5', time: { hour: 3, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 5, minute: 0, clock: '12h_spoken' } },
    ),
    expected: { value: range(cairo(MON, '15:00'), cairo(MON, '17:00')) },
  },
  {
    rule: 'R14',
    title: '«من 8 لـ 10» said 06:00 asks: 08:00 or 20:00, both within 18 h (R03)',
    now: cairo(SUN, '06:00'),
    spec: rangeSpec(
      { raw: 'من 8 لـ 10', time: { hour: 8, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 10, minute: 0, clock: '12h_spoken' } },
    ),
    expected: {
      value: range(cairo(SUN, '08:00'), cairo(SUN, '10:00')),
      precision: 'exact',
      confidence: 0.6,
      ambiguity: [
        { key: 'am', value: range(cairo(SUN, '08:00'), cairo(SUN, '10:00')) },
        { key: 'pm', value: range(cairo(SUN, '20:00'), cairo(SUN, '22:00')) },
      ],
    },
  },
  {
    rule: 'R14',
    title: '«من 8 لـ 10» said 10:00 is 20:00–22:00; tomorrow 08:00 is beyond 18 h',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من 8 لـ 10', time: { hour: 8, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 10, minute: 0, clock: '12h_spoken' } },
    ),
    expected: {
      value: range(cairo(SUN, '20:00'), cairo(SUN, '22:00')),
      confidence: 1,
      ambiguity: null,
    },
  },
  {
    rule: 'R14',
    title:
      'under `bare_hour_policy = ask`, «من 8 لـ 10» said 10:00 asks: tonight or tomorrow morning',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من 8 لـ 10', time: { hour: 8, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 10, minute: 0, clock: '12h_spoken' } },
    ),
    settings: { time_prefs: { bare_hour_policy: 'ask' } },
    expected: {
      value: range(cairo(SUN, '20:00'), cairo(SUN, '22:00')),
      confidence: 0.6,
      ambiguity: [
        { key: 'pm', value: range(cairo(SUN, '20:00'), cairo(SUN, '22:00')) },
        { key: 'am', value: range(cairo(MON, '08:00'), cairo(MON, '10:00')) },
      ],
    },
  },
  {
    rule: 'R14',
    title: '«من 8 لـ 10» said 21:00 is tomorrow 08:00–10:00',
    now: cairo(SUN, '21:00'),
    spec: rangeSpec(
      { raw: 'من 8 لـ 10', time: { hour: 8, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 10, minute: 0, clock: '12h_spoken' } },
    ),
    expected: {
      value: range(cairo(MON, '08:00'), cairo(MON, '10:00')),
      confidence: 1,
      ambiguity: null,
    },
  },
  {
    rule: 'R14',
    title: '«من 7 لـ 9» said 05:00 asks: 07:00 or 19:00',
    now: cairo(SUN, '05:00'),
    spec: rangeSpec(
      { raw: 'من 7 لـ 9', time: { hour: 7, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 9, minute: 0, clock: '12h_spoken' } },
    ),
    expected: {
      value: range(cairo(SUN, '07:00'), cairo(SUN, '09:00')),
      confidence: 0.6,
      ambiguity: [
        { key: 'am', value: range(cairo(SUN, '07:00'), cairo(SUN, '09:00')) },
        { key: 'pm', value: range(cairo(SUN, '19:00'), cairo(SUN, '21:00')) },
      ],
    },
  },
  {
    rule: 'R14',
    title: '«من 11 لـ 1» said 10:00 asks: 11:00–13:00 or 23:00–01:00',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من 11 لـ 1', time: { hour: 11, minute: 0, clock: '12h_spoken' } },
      { raw: '', time: { hour: 1, minute: 0, clock: '12h_spoken' } },
    ),
    expected: {
      value: range(cairo(SUN, '11:00'), cairo(SUN, '13:00')),
      confidence: 0.6,
      ambiguity: [
        { key: 'am', value: range(cairo(SUN, '11:00'), cairo(SUN, '13:00')) },
        { key: 'pm', value: range(cairo(SUN, '23:00'), cairo(MON, '01:00')) },
      ],
    },
  },
  {
    rule: 'R14',
    title: '«النهارده من 8 لـ 10» said 06:00 asks as well',
    now: cairo(SUN, '06:00'),
    spec: rangeSpec(
      {
        raw: 'النهارده من 8 لـ 10',
        time: { hour: 8, minute: 0, clock: '12h_spoken' },
        anchor: 'today',
      },
      { raw: '', time: { hour: 10, minute: 0, clock: '12h_spoken' } },
    ),
    expected: {
      value: range(cairo(SUN, '08:00'), cairo(SUN, '10:00')),
      confidence: 0.6,
      ambiguity: [
        { key: 'am', value: range(cairo(SUN, '08:00'), cairo(SUN, '10:00')) },
        { key: 'pm', value: range(cairo(SUN, '20:00'), cairo(SUN, '22:00')) },
      ],
    },
  },
  {
    rule: 'R14',
    title: 'a time log «قعدت من 9 لـ 11» said 16:00 is 09:00–11:00 that day',
    now: cairo(SUN, '16:00'),
    spec: rangeSpec(
      { raw: 'قعدت من 9 لـ 11', time: { hour: 9, minute: 0, clock: '12h_spoken' }, role: 'log' },
      { raw: '', time: { hour: 11, minute: 0, clock: '12h_spoken' } },
    ),
    expected: {
      value: range(cairo(SUN, '09:00'), cairo(SUN, '11:00')),
      confidence: 1,
      ambiguity: null,
    },
  },
  {
    rule: 'R14',
    title: '«من بعد الضهر للمغرب» is 12:28 to Maghrib',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من بعد الضهر للمغرب', part_of_day: 'afternoon' },
      { raw: 'المغرب', part_of_day: 'maghrib' },
    ),
    expected: { value: range(cairo(SUN, '12:28'), cairo(SUN, '17:12')), precision: 'exact' },
  },
  {
    rule: 'R14',
    title: '«الأسبوع الجاي كله» is next Saturday to Friday',
    now: SUN_10,
    spec: rangeSpec(week('الأسبوع الجاي كله', 'next'), null),
    expected: { value: range('2027-01-16', '2027-01-22'), precision: 'week' },
  },
  {
    rule: 'R14',
    title: '«الشهر الجاي كله» is all of February',
    now: SUN_10,
    spec: rangeSpec(month('الشهر الجاي كله', 'next', null), null),
    expected: { value: range('2027-02-01', '2027-02-28'), precision: 'month' },
  },
  {
    rule: 'R14',
    title: '«من بكرة لحد آخر الشهر» ends on the 31st',
    now: SUN_10,
    spec: rangeSpec(
      { raw: 'من بكرة لحد آخر الشهر', anchor: 'tomorrow' },
      { raw: 'آخر الشهر', anchor: 'month', qualifier: 'plain', month_part: 'end' },
    ),
    expected: { value: range(MON, '2027-01-31') },
  },
];

export const CASES_R06_R14: readonly TableCase[] = [
  ...r06,
  ...r07,
  ...r08,
  ...r09,
  ...r10,
  ...r11,
  ...r12,
  ...r13,
  ...r14,
];
