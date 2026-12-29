// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createFormat,
  type Day,
  type FormatOptions,
  parseWallTime,
  type WallTime,
} from './index.js';

afterEach(() => vi.unstubAllGlobals());

const make = (options: Partial<FormatOptions> = {}) =>
  createFormat({ locale: 'ar', timeZone: 'Africa/Cairo', ...options });
const ar = make();
const en = make({ locale: 'en' });
const arab = make({ numerals: 'arab' });
/** Cairo is at +02:00 in winter. */
const cairo = (text: string) => new Date(`${text}:00+02:00`);

describe('[F0.3-AC3] money', () => {
  test.each([
    [1500, '1,500 ج.م', '١٬٥٠٠ ج.م', 'EGP 1,500'],
    [0, '0 ج.م', '٠ ج.م', 'EGP 0'],
    [99.5, '99.50 ج.م', '٩٩٫٥٠ ج.م', 'EGP 99.50'],
    [1_234_567, '1,234,567 ج.م', '١٬٢٣٤٬٥٦٧ ج.م', 'EGP 1,234,567'],
  ])('%d', (value, latin, arabic, english) => {
    expect(ar.money(value)).toBe(latin);
    expect(arab.money(value)).toBe(arabic);
    expect(en.money(value)).toBe(english);
  });

  test('other currencies', () => {
    expect(en.money(1500, 'USD')).toBe('$1,500');
    expect(en.money(12.5, 'USD')).toBe('$12.50');
    expect(ar.money(1500, 'SAR')).toMatch(/^1,500\sر\.س\.$/);
  });
});

describe('relative days', () => {
  const now = cairo('2026-12-18T10:00');
  const midnight = { now, dayStart: '00:00' };

  test('[F0.3-AC4] day and time', () => {
    expect(ar.relativeTime(cairo('2026-12-19T15:30'), midnight)).toBe('بكرة 3:30 م');
    expect(en.relativeTime(cairo('2026-12-19T15:30'), midnight)).toBe('Tomorrow, 3:30 PM');
    expect(arab.relativeTime(cairo('2026-12-19T15:30'), midnight)).toBe('بكرة ٣:٣٠ م');
  });

  test.each<[Day, string, string]>([
    ['2026-12-11', 'الجمعة، 11 ديسمبر', 'Friday, December 11'],
    ['2026-12-15', 'الثلاثاء، 15 ديسمبر', 'Tuesday, December 15'],
    ['2026-12-16', 'أول امبارح', '2 days ago'],
    ['2026-12-17', 'امبارح', 'Yesterday'],
    ['2026-12-18', 'النهارده', 'Today'],
    ['2026-12-19', 'بكرة', 'Tomorrow'],
    ['2026-12-20', 'بعد بكرة', 'In 2 days'],
    ['2026-12-21', 'الاثنين', 'Monday'],
    ['2026-12-24', 'الخميس', 'Thursday'],
    ['2026-12-25', 'الجمعة، 25 ديسمبر', 'Friday, December 25'],
    ['2027-01-02', 'السبت، 2 يناير 2027', 'Saturday, January 2, 2027'],
  ])('%s', (day, arabic, english) => {
    expect(ar.relativeDay(day, midnight)).toBe(arabic);
    expect(en.relativeDay(day, midnight)).toBe(english);
  });

  test.each([
    ['2026-12-19T01:30', '05:10', '2026-12-18', 'النهارده'],
    ['2026-12-19T01:30', '05:10', '2026-12-19', 'بكرة'],
    ['2026-12-19T01:30', '05:10', '2026-12-20', 'بعد بكرة'],
    ['2026-12-19T01:30', '00:00', '2026-12-19', 'النهارده'],
    ['2026-12-19T01:30', '00:00', '2026-12-18', 'امبارح'],
    ['2026-12-19T05:09', '05:10', '2026-12-19', 'بكرة'],
    ['2026-12-19T05:10', '05:10', '2026-12-19', 'النهارده'],
    ['2027-01-01T02:00', '05:10', '2027-01-01', 'بكرة'],
    ['2026-03-01T02:00', '05:10', '2026-02-28', 'النهارده'],
  ])('[F0.3-AC7] at %s with a day from %s, %s is %s', (at, dayStart, day, word) => {
    expect(ar.relativeDay(day as Day, { now: cairo(at), dayStart })).toBe(word);
  });

  test.each([
    ['2026-12-19T01:30', '2026-12-19T02:00', 'النهارده 2:00 ص'],
    ['2026-12-19T01:30', '2026-12-19T15:00', 'بكرة 3:00 م'],
    ['2026-12-19T01:30', '2026-12-18T22:00', 'النهارده 10:00 م'],
    ['2026-12-18T22:00', '2026-12-19T02:00', 'بكرة 2:00 ص'],
    ['2026-12-19T09:00', '2026-12-19T02:00', 'النهارده 2:00 ص'],
    ['2026-12-19T10:00', '2026-12-20T02:00', 'بكرة 2:00 ص'],
    ['2026-12-19T01:30', '2026-12-20T03:30', 'بعد بكرة 3:30 ص'],
  ])('at %s, the moment %s reads %s', (at, moment, text) => {
    expect(ar.relativeTime(cairo(moment), { now: cairo(at), dayStart: '05:10' })).toBe(text);
  });

  test('across a change to summer time', () => {
    const to = { now: new Date('2027-04-29T10:00:00+02:00'), dayStart: '00:00' };
    expect(ar.relativeDay(new Date('2027-04-30T10:00:00+03:00'), to)).toBe('بكرة');
  });
});

test.each([
  ['2026-12-19T00:00', '12:00 ص', '12:00 AM', '00:00', '١٢:٠٠ ص'],
  ['2026-12-19T00:05', '12:05 ص', '12:05 AM', '00:05', '١٢:٠٥ ص'],
  ['2026-12-19T09:07', '9:07 ص', '9:07 AM', '09:07', '٩:٠٧ ص'],
  ['2026-12-19T11:59', '11:59 ص', '11:59 AM', '11:59', '١١:٥٩ ص'],
  ['2026-12-19T12:00', '12:00 م', '12:00 PM', '12:00', '١٢:٠٠ م'],
  ['2026-12-19T13:00', '1:00 م', '1:00 PM', '13:00', '١:٠٠ م'],
  ['2026-12-19T23:45', '11:45 م', '11:45 PM', '23:45', '١١:٤٥ م'],
])('time %s', (at, arabic, english, day24, digits) => {
  expect(ar.time(cairo(at))).toBe(arabic);
  expect(en.time(cairo(at))).toBe(english);
  expect(make({ clock: 24 }).time(cairo(at))).toBe(day24);
  expect(arab.time(cairo(at))).toBe(digits);
});

test.each([
  [1, 'يناير', 'January'],
  [2, 'فبراير', 'February'],
  [3, 'مارس', 'March'],
  [4, 'أبريل', 'April'],
  [5, 'مايو', 'May'],
  [6, 'يونيو', 'June'],
  [7, 'يوليو', 'July'],
  [8, 'أغسطس', 'August'],
  [9, 'سبتمبر', 'September'],
  [10, 'أكتوبر', 'October'],
  [11, 'نوفمبر', 'November'],
  [12, 'ديسمبر', 'December'],
])('month %d has its Egyptian name', (month, arabic, english) => {
  const day = `2026-${String(month).padStart(2, '0')}-05` as Day;
  expect(ar.date(day, { weekday: false })).toBe(`5 ${arabic}`);
  expect(en.date(day, { weekday: false, year: true })).toBe(`${english} 5, 2026`);
});

test('the date is that of the reader, not of the server', () => {
  const late = new Date('2026-12-18T22:30:00Z');
  expect(ar.date(late)).toBe('السبت، 19 ديسمبر');
  expect(make({ timeZone: 'America/New_York' }).date(late)).toBe('الجمعة، 18 ديسمبر');
  expect(make({ timeZone: 'Pacific/Auckland' }).date('2026-12-18')).toBe('الجمعة، 18 ديسمبر');
});

test('Hijri dates, when the engine has them', () => {
  expect(ar.hijriDate('2026-12-19')).toBe('10 رجب 1448 هـ');
  expect(arab.hijriDate('2026-12-19')).toBe('١٠ رجب ١٤٤٨ هـ');
  expect(en.hijriDate('2026-12-19')).toBe('Rajab 10, 1448 AH');
  vi.stubGlobal('Intl', undefined);
  expect(make().hijriDate('2026-12-19')).toBeUndefined();
});

test.each([
  [0, '0 دقيقة', '0 minutes'],
  [1, 'دقيقة', '1 minute'],
  [2, 'دقيقتين', '2 minutes'],
  [5, '5 دقايق', '5 minutes'],
  [11, '11 دقيقة', '11 minutes'],
  [15, 'ربع ساعة', '15 minutes'],
  [20, 'تلت ساعة', '20 minutes'],
  [30, 'نص ساعة', '30 minutes'],
  [45, 'ساعة إلا ربع', '45 minutes'],
  [59.6, 'ساعة', '1 hour'],
  [60, 'ساعة', '1 hour'],
  [62, 'ساعة ودقيقتين', '1 hour 2 minutes'],
  [70, 'ساعة و10 دقايق', '1 hour 10 minutes'],
  [75, 'ساعة وربع', '1 hour 15 minutes'],
  [80, 'ساعة وتلت', '1 hour 20 minutes'],
  [90, 'ساعة ونص', '1 hour 30 minutes'],
  [105, 'ساعة و45 دقيقة', '1 hour 45 minutes'],
  [120, 'ساعتين', '2 hours'],
  [150, 'ساعتين ونص', '2 hours 30 minutes'],
  [180, '3 ساعات', '3 hours'],
  [660, '11 ساعة', '11 hours'],
  [6000, '100 ساعة', '100 hours'],
])('a duration of %d minutes', (minutes, arabic, english) => {
  expect(ar.duration(minutes)).toBe(arabic);
  expect(en.duration(minutes)).toBe(english);
});

test.each([
  [[], '', ''],
  [['حسن'], 'حسن', 'حسن'],
  [['حسن', 'محمد'], 'حسن ومحمد', 'حسن and محمد'],
  [['حسن', 'محمد', 'سارة'], 'حسن ومحمد وسارة', 'حسن, محمد, and سارة'],
])('a list of %j', (items, arabic, english) => {
  expect(ar.list(items)).toBe(arabic);
  expect(en.list(items)).toBe(english);
});

test('the parts of one description', () => {
  expect(ar.phrases(['السبت، 19 ديسمبر 2026', '10 رجب 1448 هـ'])).toBe(
    'السبت، 19 ديسمبر 2026، 10 رجب 1448 هـ',
  );
  expect(en.phrases(['Saturday, December 19, 2026', 'Rajab 10, 1448 AH', 'Today'])).toBe(
    'Saturday, December 19, 2026, Rajab 10, 1448 AH, Today',
  );
});

test('numbers', () => {
  expect(ar.number(1500.5)).toBe('1,500.5');
  expect(arab.number(1500.5)).toBe('١٬٥٠٠٫٥');
});

test('amounts are rounded before the piastres are left out', () => {
  expect(ar.money(1500.004)).toBe('1,500 ج.م');
  expect(ar.money(1499.999)).toBe('1,500 ج.م');
  expect(ar.money(-0.001)).toBe('0 ج.م');
  expect(ar.money(-99.5)).toBe('-99.50 ج.م');
});

test('refuses values that are not a day, a number or a duration', () => {
  for (const day of ['2026-02-30', '2026-2-3', 'hello', '2026-13-01'] as Day[]) {
    expect(() => ar.date(day)).toThrow(RangeError);
  }
  expect(ar.date('2028-02-29', { weekday: false })).toBe('29 فبراير');
  expect(() => ar.date(new Date(NaN))).toThrow(RangeError);
  expect(() => ar.money(NaN)).toThrow(RangeError);
  expect(() => ar.number(Infinity)).toThrow(RangeError);
  for (const minutes of [-1, NaN, Infinity]) {
    expect(() => ar.duration(minutes)).toThrow(RangeError);
  }
});

describe('the parts of a calendar', () => {
  test('the title of a month and the names of days', () => {
    expect(ar.month('2026-12-19')).toBe('ديسمبر 2026');
    expect(arab.month('2026-12-19')).toBe('ديسمبر ٢٠٢٦');
    expect(en.month('2026-12-19')).toBe('December 2026');
    expect(ar.weekday('2026-12-19')).toBe('السبت');
    expect(en.weekday('2026-12-19')).toBe('Saturday');
  });

  test.each<[Day, string, string]>([
    ['2026-12-19', 'س', 'Sat'],
    ['2026-12-20', 'ح', 'Sun'],
    ['2026-12-21', 'ن', 'Mon'],
    ['2026-12-22', 'ث', 'Tue'],
    ['2026-12-23', 'ر', 'Wed'],
    ['2026-12-24', 'خ', 'Thu'],
    ['2026-12-25', 'ج', 'Fri'],
  ])('the short name of %s', (day, arabic, english) => {
    expect(ar.weekday(day, { isShort: true })).toBe(arabic);
    expect(en.weekday(day, { isShort: true })).toBe(english);
  });

  test('the day of the month, in both calendars', () => {
    expect(ar.dayOfMonth('2026-12-09')).toBe('9');
    expect(arab.dayOfMonth('2026-12-19')).toBe('١٩');
    expect(ar.hijriDayOfMonth('2026-12-19')).toBe('10');
    expect(arab.hijriDayOfMonth('2026-12-19')).toBe('١٠');
    expect(ar.hijriMonth('2026-12-19')).toBe('رجب 1448 هـ');
    expect(en.hijriMonth('2026-12-19')).toBe('Rajab 1448 AH');
    expect(() => ar.dayOfMonth('2026-02-30')).toThrow(RangeError);
    vi.stubGlobal('Intl', undefined);
    const without = make();
    expect(without.hijriMonth('2026-12-19')).toBeUndefined();
    expect(without.hijriDayOfMonth('2026-12-19')).toBeUndefined();
  });

  test.each([
    ['00:00', '12:00 ص', '12:00 AM', '00:00'],
    ['09:05', '9:05 ص', '9:05 AM', '09:05'],
    ['12:30', '12:30 م', '12:30 PM', '12:30'],
    ['23:59', '11:59 م', '11:59 PM', '23:59'],
  ] as const)('the time %s that a person chose', (wall, arabic, english, day24) => {
    expect(ar.wallTime(wall)).toBe(arabic);
    expect(en.wallTime(wall)).toBe(english);
    expect(make({ clock: 24 }).wallTime(wall)).toBe(day24);
  });

  test('times that are not on a clock', () => {
    for (const wall of ['24:00', '9:05', '12:60', 'noon']) {
      expect(() => ar.wallTime(wall as WallTime)).toThrow(RangeError);
    }
    expect(parseWallTime('07:45')).toEqual([7, 45]);
  });

  test('the half of the day and the clock', () => {
    expect([ar.dayPeriod(0), ar.dayPeriod(11), ar.dayPeriod(12), ar.dayPeriod(23)]).toEqual([
      'ص',
      'ص',
      'م',
      'م',
    ]);
    expect(en.dayPeriod(13)).toBe('PM');
    expect(ar.clock).toBe(12);
    expect(make({ clock: 24 }).clock).toBe(24);
    expect(ar.number(5, { minimumIntegerDigits: 2 })).toBe('05');
  });
});
