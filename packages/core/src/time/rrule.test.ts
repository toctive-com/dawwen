// SPDX-License-Identifier: AGPL-3.0-only
// T2.4-06: F2.4 R15 recurrences, their RRULE text and their occurrences in the user's zone. Table rows carry the F2.4
// rule id they test (R15; R03 for a bare hour inside a recurrence), as T2.4-08 counts them.
import { describe, expect, test } from 'vitest';
import type { CalendarProvider, HijriCalendar } from './context.js';
import { resolveContext } from './context.js';
import { DEFAULT_SUHOOR_OFFSET_MIN, prayerTimesAt } from './prayer.js';
import { resolveEgyptianExpression } from './resolve.js';
import {
  formatRRule,
  nextOccurrences,
  type Occurrence,
  parseRRule,
  type RecurrenceSeries,
  recurrenceDays,
  resolveRecurrence,
} from './rrule.js';
import type { WhenPoint, WhenSpec } from './when-spec.js';
import { addDays, isoDate, type LocalDate, localDateOf, toLocal } from './zone.js';

const ZONE = 'Africa/Cairo';
const cairo = prayerTimesAt();

const unused = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const hijri: HijriCalendar = { toHijri: unused('toHijri'), fromHijri: unused('fromHijri') };
/** `core/calendar` with the Ramadan rows of 1448 and 1449 (Umm al-Qura, SPIKE-09) and nothing else. */
const RAMADAN: readonly [string, string][] = [
  ['2027-02-08', '2027-03-08'],
  ['2028-01-28', '2028-02-25'],
];
const calendar: CalendarProvider = {
  days: (from, to) =>
    RAMADAN.filter(([start, end]) => start <= isoDate(to) && end >= isoDate(from)).map(
      ([start, end]) => ({
        kind: 'ramadan',
        key: null,
        name: 'رمضان',
        start: date(start),
        end: date(end),
        source: 'computed',
        confirmed: false,
      }),
    ),
};
const context = (now: string, time_prefs?: unknown) =>
  resolveContext({ now: new Date(now), prayer_times: cairo, hijri, calendar, time_prefs });

const date = (iso: string): LocalDate => {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return { year, month, day };
};
const wall = (instant: Date) => {
  const { year, month, day, hour, minute } = toLocal(instant, ZONE);
  return `${isoDate({ year, month, day })} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};
const days = (rrule: string, start: string, n: number) => {
  const found: string[] = [];
  for (const day of recurrenceDays(parseRRule(rrule), date(start))) {
    found.push(isoDate(day));
    if (found.length >= n) break;
  }
  return found;
};

const point = (fields: Partial<WhenPoint>): WhenPoint => ({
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
  ...fields,
});
const spec = (fields: Partial<WhenSpec>): WhenSpec => ({
  ...point(fields),
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
  ...fields,
});
type Recurrence = NonNullable<WhenSpec['recurrence']>;
const every = (fields: Partial<Recurrence>): Recurrence => ({
  freq: 'daily',
  interval: 1,
  byday: [],
  bymonthday: null,
  month_part: null,
  ...fields,
});

const resolved = (fields: Partial<WhenSpec>, now: string, prefs?: unknown) => {
  const result = resolveRecurrence(spec(fields), context(now, prefs));
  if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
  return result;
};
const firstAt = (first: Occurrence) => (first.at ? wall(first.at) : isoDate(first.date));

describe('RRULE text', () => {
  test.each([
    'FREQ=DAILY',
    'FREQ=WEEKLY;BYDAY=SU',
    'FREQ=WEEKLY;BYDAY=MO,TH',
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA;WKST=SA',
    'FREQ=MONTHLY;BYMONTHDAY=1',
    'FREQ=MONTHLY;BYMONTHDAY=-1',
    'FREQ=MONTHLY;BYMONTHDAY=1,15,-1',
    'FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=15',
    'FREQ=DAILY;COUNT=10',
    'FREQ=DAILY;UNTIL=20270131',
    'FREQ=DAILY;UNTIL=20270131T220000Z',
  ])('%s is canonical and round-trips', (text) => {
    expect(formatRRule(parseRRule(text))).toBe(text);
  });

  test('reads the RRULE: prefix, any case and any part order, and writes the canonical form', () => {
    expect(formatRRule(parseRRule('RRULE:byday=th,mo;freq=weekly;interval=1'))).toBe(
      'FREQ=WEEKLY;BYDAY=MO,TH',
    );
    // BYDAY in the order of the rule's week: Saturday first under WKST=SA (D-036).
    expect(formatRRule(parseRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SA,SU;WKST=SA'))).toBe(
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,SU,FR;WKST=SA',
    );
  });

  test('WKST defaults to Monday (RFC 5545) and is written only where it changes the occurrences', () => {
    expect(parseRRule('FREQ=WEEKLY;BYDAY=SU').wkst).toBe('mon');
    expect(formatRRule({ ...parseRRule('FREQ=WEEKLY;BYDAY=SU'), wkst: 'sat' })).toBe(
      'FREQ=WEEKLY;BYDAY=SU',
    );
  });

  test.each([
    ['', /FREQ|RRULE part/],
    ['FREQ=HOURLY', /Unsupported FREQ/],
    ['BYDAY=MO', /Unsupported FREQ/],
    ['FREQ=DAILY;FREQ=WEEKLY', /twice/],
    ['FREQ=MONTHLY;BYDAY=1MO', /BYDAY/],
    ['FREQ=MONTHLY;BYDAY=-1FR', /BYDAY/],
    ['FREQ=DAILY;BYHOUR=9', /Unsupported RRULE part: BYHOUR/],
    ['FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO,TU,WE,TH,FR', /BYSETPOS/],
    ['FREQ=DAILY;INTERVAL=0', /INTERVAL out of range/],
    ['FREQ=DAILY;INTERVAL=x', /not a number/],
    ['FREQ=MONTHLY;BYMONTHDAY=0', /BYMONTHDAY out of range/],
    ['FREQ=MONTHLY;BYMONTHDAY=32', /BYMONTHDAY out of range/],
    ['FREQ=YEARLY;BYMONTH=13', /BYMONTH out of range/],
    ['FREQ=WEEKLY;BYMONTHDAY=1', /not allowed with FREQ=WEEKLY/],
    ['FREQ=DAILY;COUNT=3;UNTIL=20270101', /COUNT and UNTIL/],
    ['FREQ=DAILY;UNTIL=20270230', /UNTIL/],
    ['FREQ=DAILY;UNTIL=20270101T120000', /UNTIL/],
  ])('refuses %j', (text, message) => {
    expect(() => parseRRule(text)).toThrow(message);
  });
});

describe('the days of a rule', () => {
  test.each([
    ['every day', 'FREQ=DAILY', '2027-01-30', ['2027-01-30', '2027-01-31', '2027-02-01']],
    [
      'every other day',
      'FREQ=DAILY;INTERVAL=2',
      '2027-01-30',
      ['2027-01-30', '2027-02-01', '2027-02-03'],
    ],
    // DAILY with BYDAY limits: a «كل يوم شغل» of Sunday–Thursday (F4.3 AC3).
    [
      'work days Sun–Thu',
      'FREQ=DAILY;BYDAY=SU,MO,TU,WE,TH',
      '2027-01-07',
      ['2027-01-07', '2027-01-10', '2027-01-11', '2027-01-12'],
    ],
    [
      'Monday and Thursday',
      'FREQ=WEEKLY;BYDAY=MO,TH',
      '2027-01-05',
      ['2027-01-07', '2027-01-11', '2027-01-14', '2027-01-18'],
    ],
    // Every other week with Saturday-start weeks (D-036): Friday 8th and Saturday 9th are in different weeks.
    [
      'fortnightly Sat+Fri, WKST=SA',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,FR;WKST=SA',
      '2027-01-02',
      ['2027-01-02', '2027-01-08', '2027-01-16', '2027-01-22'],
    ],
    // The same with Monday weeks: Saturday 2nd and Friday 8th now fall in different weeks.
    [
      'fortnightly Sat+Fri, WKST=MO',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,FR',
      '2027-01-02',
      ['2027-01-02', '2027-01-15', '2027-01-16', '2027-01-29'],
    ],
    [
      'last day of the month, through a leap February',
      'FREQ=MONTHLY;BYMONTHDAY=-1',
      '2027-12-15',
      ['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31'],
    ],
    [
      'the 31st skips the short months (RFC 5545)',
      'FREQ=MONTHLY;BYMONTHDAY=31',
      '2027-01-31',
      ['2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31'],
    ],
    [
      'the 1st and the 15th',
      'FREQ=MONTHLY;BYMONTHDAY=1,15',
      '2027-01-10',
      ['2027-01-15', '2027-02-01', '2027-02-15', '2027-03-01'],
    ],
    [
      'every Friday of the month',
      'FREQ=MONTHLY;BYDAY=FR',
      '2027-01-01',
      ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22'],
    ],
    [
      'a Friday the 13th',
      'FREQ=MONTHLY;BYMONTHDAY=13;BYDAY=FR',
      '2027-01-01',
      ['2027-08-13', '2028-10-13', '2029-04-13', '2029-07-13'],
    ],
    [
      '29 February every year',
      'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29',
      '2027-01-01',
      ['2028-02-29', '2032-02-29', '2036-02-29'],
    ],
    [
      'yearly BYMONTHDAY expands over every month',
      'FREQ=YEARLY;BYMONTHDAY=1',
      '2027-11-15',
      ['2027-12-01', '2028-01-01', '2028-02-01'],
    ],
    ['COUNT', 'FREQ=WEEKLY;BYDAY=SU;COUNT=2', '2027-01-01', ['2027-01-03', '2027-01-10']],
  ])('%s', (_name, rrule, start, expected) => {
    expect(days(rrule, start, expected.length + (rrule.includes('COUNT') ? 5 : 0))).toEqual(
      expected,
    );
  });

  test('a rule that can never match is refused instead of looping or ending quietly', () => {
    expect(() => days('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', '2027-01-01', 1)).toThrow(
      /within 400 years/,
    );
    expect(() => days('FREQ=DAILY;BYMONTH=4;BYMONTHDAY=31', '2027-01-01', 1)).toThrow(RangeError);
  });

  test('a sparse DAILY rule is searched by calendar span, not by a count of days', () => {
    // A Friday 29 April: five years after the start (python-dateutil agrees).
    expect(days('FREQ=DAILY;BYDAY=FR;BYMONTHDAY=29;BYMONTH=4;COUNT=1', '2028-05-28', 3)).toEqual([
      '2033-04-29',
    ]);
    expect(days('FREQ=DAILY;BYDAY=FR;BYMONTHDAY=29;BYMONTH=2', '2027-01-01', 2)).toEqual([
      '2036-02-29',
      '2064-02-29',
    ]);
  });

  test('skipping ahead to a later day gives the same days as walking from the start', () => {
    for (const rrule of [
      'FREQ=DAILY;INTERVAL=3',
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,TU;WKST=SA',
      'FREQ=WEEKLY;INTERVAL=3;BYDAY=FR',
      'FREQ=MONTHLY;INTERVAL=5;BYMONTHDAY=-1',
      'FREQ=YEARLY;INTERVAL=2;BYMONTH=6;BYMONTHDAY=30',
    ]) {
      const rule = parseRRule(rrule);
      const start = date('2027-01-02');
      for (const later of ['2027-01-02', '2027-03-17', '2029-11-30', '2040-07-04']) {
        const walked: string[] = [];
        for (const day of recurrenceDays(rule, start)) {
          if (isoDate(day) >= later) walked.push(isoDate(day));
          if (walked.length >= 5) break;
        }
        const skipped: string[] = [];
        for (const day of recurrenceDays(rule, start, date(later))) {
          if (isoDate(day) >= later) skipped.push(isoDate(day));
          if (skipped.length >= 5) break;
        }
        expect(skipped, `${rrule} from ${later}`).toEqual(walked);
      }
    }
  });
});

describe('occurrences in the user zone', () => {
  const nine: RecurrenceSeries = {
    rrule: 'FREQ=DAILY',
    start: date('2027-01-01'),
    time: { kind: 'clock', hour: 9, minute: 0 },
  };

  test('a daily 09:00 keeps its wall-clock time across both Cairo clock changes of 2027', () => {
    const spring = nextOccurrences(nine, new Date('2027-04-28T00:00:00Z'), ZONE, 4);
    expect(spring.map(({ at }) => wall(at!))).toEqual([
      '2027-04-28 09:00',
      '2027-04-29 09:00',
      '2027-04-30 09:00',
      '2027-05-01 09:00',
    ]);
    // 09:00 is 07:00Z in winter and 06:00Z in summer.
    expect(spring.map(({ at }) => at!.toISOString().slice(11, 16))).toEqual([
      '07:00',
      '07:00',
      '06:00',
      '06:00',
    ]);
    const autumn = nextOccurrences(nine, new Date('2027-10-27T00:00:00Z'), ZONE, 3);
    expect(autumn.map(({ at }) => at!.toISOString().slice(11, 16))).toEqual([
      '06:00',
      '06:00',
      '07:00',
    ]);
    expect(autumn.every(({ dst_shift }) => dst_shift === null)).toBe(true);
  });

  test('a time the clocks skip moves to the first valid minute; a repeated one takes the first (Behavior 5)', () => {
    const halfPastMidnight = { ...nine, time: { kind: 'clock', hour: 0, minute: 30 } } as const;
    const [skipped] = nextOccurrences(halfPastMidnight, new Date('2027-04-29T20:00:00Z'), ZONE, 1);
    expect(isoDate(skipped!.date)).toBe('2027-04-30');
    expect(wall(skipped!.at!)).toBe('2027-04-30 01:00');
    expect(skipped!.dst_shift).toBe('skipped');

    const halfPastEleven = { ...nine, time: { kind: 'clock', hour: 23, minute: 30 } } as const;
    const [repeated] = nextOccurrences(halfPastEleven, new Date('2027-10-28T12:00:00Z'), ZONE, 1);
    expect(repeated!.at!.toISOString()).toBe('2027-10-28T20:30:00.000Z');
    expect(repeated!.dst_shift).toBe('repeated');
  });

  test('property: for 1,000 random instants across 2027–2029, a daily HH:MM lands on that wall time on consecutive days', () => {
    let seed = 0x5eed;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const from = Date.UTC(2027, 0, 1);
    const span = Date.UTC(2030, 0, 1) - from;
    for (let index = 0; index < 1_000; index += 1) {
      // Minutes 01:00–23:59 exist every day in Cairo; 00:xx is skipped once a year (tested above).
      const hour = 1 + Math.floor(random() * 23);
      const minute = Math.floor(random() * 60);
      const series: RecurrenceSeries = {
        rrule: 'FREQ=DAILY',
        start: date('2026-12-31'),
        time: { kind: 'clock', hour, minute },
      };
      const now = new Date(from + Math.floor(random() * span));
      const found = nextOccurrences(series, now, ZONE, 3);
      expect(found).toHaveLength(3);
      found.forEach((occurrence, at) => {
        const local = toLocal(occurrence.at!, ZONE);
        expect([local.hour, local.minute]).toEqual([hour, minute]);
        expect(isoDate(local)).toBe(isoDate(occurrence.date));
        expect(occurrence.at!.getTime()).toBeGreaterThanOrEqual(now.getTime());
        if (at > 0) expect(isoDate(occurrence.date)).toBe(isoDate(addDays(found[at - 1]!.date, 1)));
      });
      // The first is the first: the day before's (if any) was already past.
      const first = found[0]!;
      if (compareIso(isoDate(first.date), isoDate(localDateOf(now, ZONE))) > 0) {
        const local = toLocal(now, ZONE);
        expect(local.hour * 60 + local.minute).toBeGreaterThanOrEqual(hour * 60 + minute);
      }
    }
  }, 60_000);

  test('a day series counts from the day of `from` in the zone, not in UTC', () => {
    const daily: RecurrenceSeries = { ...nine, time: { kind: 'day' } };
    // 23:30Z on 31 Jan is already 1 Feb in Cairo.
    const found = nextOccurrences(daily, new Date('2027-01-31T23:30:00Z'), ZONE, 2);
    expect(found.map(({ date: day }) => isoDate(day))).toEqual(['2027-02-01', '2027-02-02']);
    expect(found.every(({ at }) => at === null)).toBe(true);
  });

  test('UNTIL as a day is inclusive in the zone; as an instant it compares instants', () => {
    const until = nextOccurrences(
      { ...nine, rrule: 'FREQ=DAILY;UNTIL=20270103' },
      new Date('2027-01-01T00:00:00Z'),
      ZONE,
      10,
    );
    expect(until.map(({ at }) => wall(at!))).toEqual([
      '2027-01-01 09:00',
      '2027-01-02 09:00',
      '2027-01-03 09:00',
    ]);
    const instant = nextOccurrences(
      { ...nine, rrule: 'FREQ=DAILY;UNTIL=20270103T065959Z' },
      new Date('2027-01-01T00:00:00Z'),
      ZONE,
      10,
    );
    expect(instant).toHaveLength(2);
  });

  test('COUNT counts from the start, also when `from` is later', () => {
    const found = nextOccurrences(
      { ...nine, rrule: 'FREQ=DAILY;COUNT=5' },
      new Date('2027-01-04T00:00:00Z'),
      ZONE,
      10,
    );
    expect(found.map(({ date: day }) => isoDate(day))).toEqual(['2027-01-04', '2027-01-05']);
  });

  test('refuses a bad `from`, zone, count, anchor, or a prayer series without prayer times', () => {
    const now = new Date('2027-01-01T00:00:00Z');
    expect(() => nextOccurrences(nine, new Date('x'), ZONE, 1)).toThrow(/Invalid from/);
    expect(() => nextOccurrences(nine, now, 'Mars/Olympus', 1)).toThrow(/time zone/);
    expect(() => nextOccurrences(nine, now, ZONE, -1)).toThrow(/Invalid count/);
    expect(nextOccurrences(nine, now, ZONE, 0)).toEqual([]);
    const fajr: RecurrenceSeries = {
      ...nine,
      time: { kind: 'prayer', anchor: { prayer: 'fajr', relation: 'after', offset_min: 30 } },
    };
    expect(() => nextOccurrences(fajr, now, ZONE, 1)).toThrow(/prayer_times/);
    const far: RecurrenceSeries = {
      ...nine,
      time: { kind: 'prayer', anchor: { prayer: 'fajr', relation: 'after', offset_min: 900 } },
    };
    expect(() => nextOccurrences(far, now, ZONE, 1, { prayer_times: cairo })).toThrow(/anchor/);
  });
});

describe('prayer-anchored series across Ramadan and the clock changes', () => {
  const MINUTE = 60_000;
  const afterFajr: RecurrenceSeries = {
    rrule: 'FREQ=DAILY',
    start: date('2027-01-01'),
    time: { kind: 'prayer', anchor: { prayer: 'fajr', relation: 'after', offset_min: 30 } },
  };

  test.each([
    // Ramadan 1448 is 8 Feb – 8 Mar 2027 (Umm al-Qura, SPIKE-09): the rule is the same every day of it.
    ['Ramadan 1448', '2027-02-05', 35],
    ['the spring clock change', '2027-04-26', 10],
    ['the autumn clock change', '2027-10-24', 10],
  ])('«كل يوم بعد الفجر» through %s is each day’s Fajr + 30 min', (_name, from, count) => {
    const start = new Date(`${from}T00:00:00Z`);
    const found = nextOccurrences(afterFajr, start, ZONE, count, { prayer_times: cairo });
    expect(found).toHaveLength(count);
    found.forEach((occurrence, index) => {
      expect(isoDate(occurrence.date)).toBe(isoDate(addDays(date(from), index)));
      expect(occurrence.at!.getTime()).toBe(cairo(occurrence.date).fajr.getTime() + 30 * MINUTE);
      // Fajr in Cairo is between 03:00 and 05:30 local all year, so the occurrence stays on its own day.
      const local = toLocal(occurrence.at!, ZONE);
      expect(isoDate(local)).toBe(isoDate(occurrence.date));
      expect(local.hour).toBeGreaterThanOrEqual(3);
      expect(local.hour).toBeLessThanOrEqual(6);
    });
    // Consecutive Fajr times move by minutes, never by the hour of a clock change.
    for (let index = 1; index < found.length; index += 1) {
      const step = found[index]!.at!.getTime() - found[index - 1]!.at!.getTime();
      expect(Math.abs(step - 1440 * MINUTE)).toBeLessThanOrEqual(3 * MINUTE);
    }
  });

  test('«قبل الفجر» of a day falls on the night before it, and is found from that evening', () => {
    const beforeFajr: RecurrenceSeries = {
      ...afterFajr,
      time: { kind: 'prayer', anchor: { prayer: 'fajr', relation: 'before', offset_min: 600 } },
    };
    // Fajr on 10 Jan 2027 is about 05:20 local, so 10 h before is about 19:20 on the 9th.
    const [first] = nextOccurrences(beforeFajr, new Date('2027-01-09T15:00:00Z'), ZONE, 1, {
      prayer_times: cairo,
    });
    expect(isoDate(first!.date)).toBe('2027-01-10');
    expect(wall(first!.at!).startsWith('2027-01-09 19:')).toBe(true);
  });

  test('«كل يوم بعد الفطار» in Ramadan is Maghrib + 45 each day (R17)', () => {
    const resolution = resolved(
      { raw: 'كل يوم بعد الفطار', part_of_day: 'after_iftar', recurrence: every({}) },
      '2027-02-08T10:00:00Z',
    );
    const found = nextOccurrences(resolution.series, new Date('2027-02-08T10:00:00Z'), ZONE, 29, {
      prayer_times: cairo,
    });
    for (const occurrence of found) {
      expect(occurrence.at!.getTime()).toBe(cairo(occurrence.date).maghrib.getTime() + 45 * MINUTE);
    }
  });
});

describe('R15: a WhenSpec recurrence to RRULE + time', () => {
  // Thursday 7 Jan 2027, 10:00 Cairo (08:00Z). Fajr ≈ 05:20, Dhuhr ≈ 12:05, Asr ≈ 14:55.
  const NOW = '2027-01-07T08:00:00Z';

  test('R15 an INTERVAL counts from the first matching day, not from the day it was said', () => {
    const result = resolved(
      {
        raw: 'كل 3 أسابيع يوم حد وتلات',
        recurrence: every({ freq: 'weekly', interval: 3, byday: ['sun', 'tue'] }),
      },
      NOW,
    );
    expect(result.resolution.value).toMatchObject({
      kind: 'recurrence',
      rrule: 'FREQ=WEEKLY;INTERVAL=3;BYDAY=SU,TU;WKST=SA',
    });
    const found = nextOccurrences(result.series, new Date(NOW), ZONE, 4);
    expect(found.map(({ date: day }) => isoDate(day))).toEqual([
      '2027-01-10',
      '2027-01-12',
      '2027-01-31',
      '2027-02-02',
    ]);
  });

  test.each<[string, string, Partial<WhenSpec>, string, string, 'exact' | 'day']>([
    [
      'R15',
      'كل يوم حد',
      { anchor: 'none', recurrence: every({ freq: 'weekly', byday: ['sun'] }) },
      'FREQ=WEEKLY;BYDAY=SU',
      '2027-01-10',
      'day',
    ],
    [
      'R15',
      'كل يوم حد (anchor weekday)',
      { anchor: 'weekday', weekday: 'sun', recurrence: every({ freq: 'weekly' }) },
      'FREQ=WEEKLY;BYDAY=SU',
      '2027-01-10',
      'day',
    ],
    [
      'R15',
      'كل أسبوع (said on a Thursday)',
      { recurrence: every({ freq: 'weekly' }) },
      'FREQ=WEEKLY;BYDAY=TH',
      '2027-01-07',
      'day',
    ],
    [
      'R15',
      'كل اتنين وخميس',
      { recurrence: every({ freq: 'weekly', byday: ['mon', 'thu'] }) },
      'FREQ=WEEKLY;BYDAY=MO,TH',
      '2027-01-07',
      'day',
    ],
    [
      'R15',
      'كل أسبوعين يوم سبت (Saturday weeks, D-036)',
      { recurrence: every({ freq: 'weekly', interval: 2, byday: ['sat'] }) },
      'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA;WKST=SA',
      '2027-01-09',
      'day',
    ],
    [
      'R15',
      'كل أول شهر',
      { recurrence: every({ freq: 'monthly', bymonthday: 1 }) },
      'FREQ=MONTHLY;BYMONTHDAY=1',
      '2027-02-01',
      'day',
    ],
    [
      'R15',
      'أول كل شهر (month_part)',
      { recurrence: every({ freq: 'monthly', month_part: 'start' }) },
      'FREQ=MONTHLY;BYMONTHDAY=1',
      '2027-02-01',
      'day',
    ],
    [
      'R15',
      'آخر كل شهر',
      { recurrence: every({ freq: 'monthly', bymonthday: -1 }) },
      'FREQ=MONTHLY;BYMONTHDAY=-1',
      '2027-01-31',
      'day',
    ],
    [
      'R15',
      'كل نص شهر (anchor month)',
      { anchor: 'month', month_part: 'mid', recurrence: every({ freq: 'monthly' }) },
      'FREQ=MONTHLY;BYMONTHDAY=15',
      '2027-01-15',
      'day',
    ],
    [
      'R15',
      'كل شهر (said on the 7th)',
      { recurrence: every({ freq: 'monthly' }) },
      'FREQ=MONTHLY;BYMONTHDAY=7',
      '2027-01-07',
      'day',
    ],
    [
      'R15',
      'كل سنة (said on 7 January)',
      { recurrence: every({ freq: 'yearly' }) },
      'FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=7',
      '2027-01-07',
      'day',
    ],
    [
      'R15',
      'كل سنة يوم 15/3',
      {
        anchor: 'date',
        date: { day: 15, month: 3, year: null, calendar: 'gregorian' },
        recurrence: every({ freq: 'yearly' }),
      },
      'FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=15',
      '2027-03-15',
      'day',
    ],
    ['R15', 'كل يوم', { recurrence: every({}) }, 'FREQ=DAILY', '2027-01-07', 'day'],
    [
      'R15',
      'كل يوم الصبح (09:00, already past at 10:00)',
      { part_of_day: 'morning', recurrence: every({}) },
      'FREQ=DAILY',
      '2027-01-08 09:00',
      'exact',
    ],
    [
      'R15',
      'كل يوم بالليل',
      { part_of_day: 'night', recurrence: every({}) },
      'FREQ=DAILY',
      '2027-01-07 21:00',
      'exact',
    ],
    [
      'R15',
      'كل يوم 8 الصبح',
      { raw: 'كل يوم 8 الصبح', part_of_day: 'morning', recurrence: every({}) },
      'FREQ=DAILY',
      '2027-01-08 08:00',
      'exact',
    ],
    [
      'R03',
      'كل يوم الساعة 5 (a bare 1–6 is PM)',
      { raw: 'كل يوم الساعة 5', recurrence: every({}) },
      'FREQ=DAILY',
      '2027-01-07 17:00',
      'exact',
    ],
    [
      'R15',
      'كل اتنين الساعة 5',
      { raw: 'كل اتنين الساعة 5', recurrence: every({ freq: 'weekly', byday: ['mon'] }) },
      'FREQ=WEEKLY;BYDAY=MO',
      '2027-01-11 17:00',
      'exact',
    ],
    [
      'R15',
      'كل يوم الصبح بساعة (an offset on a clock part)',
      {
        part_of_day: 'morning',
        offset: { minutes: 0, hours: 1, days: 0, weeks: 0, months: 0 },
        recurrence: every({}),
      },
      'FREQ=DAILY',
      '2027-01-07 10:00',
      'exact',
    ],
    [
      'R15',
      'من بكرة كل يوم',
      { raw: 'من بكرة كل يوم', anchor: 'tomorrow', recurrence: every({}) },
      'FREQ=DAILY',
      '2027-01-08',
      'day',
    ],
  ])('%s %s', (_rule, raw, fields, rrule, first, precision) => {
    const result = resolved({ raw, ...fields }, NOW);
    expect(result.resolution.value).toMatchObject({ kind: 'recurrence', rrule });
    expect(result.resolution.rule).toBe('R15');
    expect(result.resolution.precision).toBe(precision);
    expect(result.resolution.ambiguity).toBeNull();
    expect(result.series.rrule).toBe(rrule);
    expect(firstAt(result.first)).toBe(first);
    expect(isoDate(result.series.start)).toBe(isoDate(result.first.date));
    // The series gives back its first occurrence.
    const [again] = nextOccurrences(result.series, new Date(NOW), ZONE, 1, { prayer_times: cairo });
    expect(again).toEqual(result.first);
  });

  test.each<
    [string, Partial<WhenSpec>, string, { prayer: string; relation: string; offset_min: number }]
  >([
    [
      'كل يوم بعد الفجر',
      { part_of_day: 'after_fajr' },
      'FREQ=DAILY',
      { prayer: 'fajr', relation: 'after', offset_min: 30 },
    ],
    [
      'كل يوم الفجر',
      { part_of_day: 'fajr' },
      'FREQ=DAILY',
      { prayer: 'fajr', relation: 'after', offset_min: 0 },
    ],
    [
      'كل يوم بعد الضهر',
      { part_of_day: 'after_dhuhr' },
      'FREQ=DAILY',
      { prayer: 'dhuhr', relation: 'after', offset_min: 30 },
    ],
    [
      'فكرني كل يوم قبل المغرب',
      { role: 'remind', part_of_day: 'before_maghrib' },
      'FREQ=DAILY',
      { prayer: 'maghrib', relation: 'before', offset_min: 30 },
    ],
    [
      'كل يوم بعد العصر بربع ساعة',
      { part_of_day: 'asr', offset: { minutes: 15, hours: 0, days: 0, weeks: 0, months: 0 } },
      'FREQ=DAILY',
      { prayer: 'asr', relation: 'after', offset_min: 15 },
    ],
    [
      'كل يوم قبل المغرب بساعة',
      { part_of_day: 'maghrib', offset: { minutes: 0, hours: -1, days: 0, weeks: 0, months: 0 } },
      'FREQ=DAILY',
      { prayer: 'maghrib', relation: 'before', offset_min: 60 },
    ],
    [
      'لازم أخلص كل يوم قبل المغرب (a deadline: the adhan itself)',
      { role: 'due', part_of_day: 'before_maghrib' },
      'FREQ=DAILY',
      { prayer: 'maghrib', relation: 'after', offset_min: 0 },
    ],
    [
      'كل يوم السحور',
      { part_of_day: 'suhoor' },
      'FREQ=DAILY',
      { prayer: 'fajr', relation: 'before', offset_min: DEFAULT_SUHOOR_OFFSET_MIN },
    ],
  ])(
    'R15 %s is a daily rule plus a prayer anchor, not a clock time',
    (raw, fields, rrule, anchor) => {
      const result = resolved({ raw, recurrence: every({}), ...fields }, NOW);
      expect(result.resolution.value).toMatchObject({ kind: 'recurrence', rrule });
      expect(result.series.time).toEqual({ kind: 'prayer', anchor });
      expect(result.resolution.precision).toBe('exact');
      const signed = anchor.relation === 'before' ? -anchor.offset_min : anchor.offset_min;
      const day = result.first.date;
      expect(result.first.at!.getTime()).toBe(
        cairo(day)[anchor.prayer as 'fajr'].getTime() + signed * 60_000,
      );
      expect(result.first.at!.getTime()).toBeGreaterThanOrEqual(new Date(NOW).getTime());
    },
  );

  test('R15 «نص الليل» is 00:00 after the day named (R02), stored on the day it happens', () => {
    // Said Thursday 7 Jan 10:00: the first is the night after this Thursday, Fri 8 Jan 00:00.
    const weekly = resolved(
      {
        raw: 'كل خميس نص الليل',
        part_of_day: 'midnight',
        recurrence: every({ freq: 'weekly', byday: ['thu'] }),
      },
      NOW,
    );
    expect(weekly.resolution.value).toMatchObject({
      kind: 'recurrence',
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });
    expect(weekly.series.time).toEqual({ kind: 'clock', hour: 0, minute: 0 });
    expect(
      nextOccurrences(weekly.series, new Date(NOW), ZONE, 3).map(({ at }) => wall(at!)),
    ).toEqual(['2027-01-08 00:00', '2027-01-15 00:00', '2027-01-22 00:00']);

    const monthEnd = resolved(
      {
        raw: 'آخر كل شهر نص الليل',
        part_of_day: 'midnight',
        recurrence: every({ freq: 'monthly', bymonthday: -1 }),
      },
      NOW,
    );
    expect(monthEnd.resolution.value).toMatchObject({
      kind: 'recurrence',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=1',
    });
    expect(
      nextOccurrences(monthEnd.series, new Date(NOW), ZONE, 3).map(({ at }) => wall(at!)),
    ).toEqual(['2027-02-01 00:00', '2027-03-01 00:00', '2027-04-01 00:00']);

    const fifteenth = resolved(
      {
        raw: 'كل 15 في الشهر نص الليل',
        part_of_day: 'midnight',
        recurrence: every({ freq: 'monthly', bymonthday: 15 }),
      },
      NOW,
    );
    expect(
      fifteenth.resolution.value.kind === 'recurrence' && fifteenth.resolution.value.rrule,
    ).toBe('FREQ=MONTHLY;BYMONTHDAY=16');
    expect(wall(fifteenth.first.at!)).toBe('2027-01-16 00:00');

    // «كل يوم نص الليل» said at 10:00 is tonight's midnight.
    const daily = resolved(
      { raw: 'كل يوم نص الليل', part_of_day: 'midnight', recurrence: every({}) },
      NOW,
    );
    expect(wall(daily.first.at!)).toBe('2027-01-08 00:00');

    // The day after the 31st is not one day of every month: not written as a rule.
    expect(
      resolveRecurrence(
        spec({
          raw: 'كل 31 نص الليل',
          part_of_day: 'midnight',
          recurrence: every({ freq: 'monthly', bymonthday: 31 }),
        }),
        context(NOW),
      ),
    ).toMatchObject({ ok: false, feature: 'recurrence:time_shift' });
  });

  test('R17 a Ramadan part resolves outside Ramadan with confidence 0.6, inside with 1', () => {
    const iftar = {
      raw: 'كل يوم بعد الفطار',
      part_of_day: 'after_iftar' as const,
      recurrence: every({}),
    };
    expect(resolved(iftar, NOW).resolution.confidence).toBe(0.6);
    expect(resolved(iftar, '2027-02-10T08:00:00Z').resolution.confidence).toBe(1);
    // Said on the last day of Ramadan after iftar: the first occurrence is the day after, Eid.
    expect(resolved(iftar, '2027-03-08T18:00:00Z').resolution.confidence).toBe(0.6);
    // Taraweeh belongs to the next fasting day: the eve of Ramadan counts, the eve of Eid does not.
    const taraweeh = {
      raw: 'كل يوم التراويح',
      part_of_day: 'taraweeh' as const,
      recurrence: every({}),
    };
    expect(resolved(taraweeh, '2027-02-07T08:00:00Z').resolution.confidence).toBe(1);
    expect(resolved(taraweeh, '2027-03-08T08:00:00Z').resolution.confidence).toBe(0.6);
    // Not a Ramadan part: the calendar does not matter.
    const fajr = {
      raw: 'كل يوم بعد الفجر',
      part_of_day: 'after_fajr' as const,
      recurrence: every({}),
    };
    expect(resolved(fajr, NOW).resolution.confidence).toBe(1);
  });

  test('R15 «كل سنة 30/2» names a day no year has: invalid, so extract.datetime re-reads it', () => {
    expect(
      resolveRecurrence(
        spec({
          raw: 'كل سنة 30/2',
          anchor: 'date',
          date: { day: 30, month: 2, year: null, calendar: 'gregorian' },
          recurrence: every({ freq: 'yearly' }),
        }),
        context(NOW),
      ),
    ).toEqual({ ok: false, reason: 'invalid', issues: ['recurrence_out_of_range'] });
  });

  test('R15 «كل يوم بعد الفجر» said at 10:00 starts tomorrow; said at 03:00 starts today', () => {
    const spec_ = {
      raw: 'كل يوم بعد الفجر',
      part_of_day: 'after_fajr' as const,
      recurrence: every({}),
    };
    expect(isoDate(resolved(spec_, NOW).first.date)).toBe('2027-01-08');
    expect(isoDate(resolved(spec_, '2027-01-07T01:00:00Z').first.date)).toBe('2027-01-07');
  });

  test('R15 «كل جمعة بعد الصلاة» is Friday Dhuhr + 45 (F2.4 edge case)', () => {
    const result = resolved(
      {
        raw: 'كل جمعة بعد الصلاة',
        part_of_day: 'after_jumuah',
        recurrence: every({ freq: 'weekly', byday: ['fri'] }),
      },
      NOW,
    );
    expect(result.resolution.value).toMatchObject({
      kind: 'recurrence',
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });
    expect(result.series.time).toEqual({
      kind: 'prayer',
      anchor: { prayer: 'dhuhr', relation: 'after', offset_min: 45 },
    });
    expect(isoDate(result.first.date)).toBe('2027-01-08');
    // Jumu'ah with no day given is still Friday.
    const bare = resolved(
      { raw: 'كل جمعة', part_of_day: 'jumuah', recurrence: every({ freq: 'weekly' }) },
      NOW,
    );
    expect(bare.resolution.value).toMatchObject({
      kind: 'recurrence',
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });
  });

  test('R03 inside R15: a bare 7–11 always asks between both readings, the nearer first', () => {
    const result = resolved({ raw: 'كل يوم الساعة 8', recurrence: every({}) }, NOW);
    expect(result.resolution.confidence).toBe(0.6);
    // Each option is a whole series: the same rule at the other time of day.
    expect(result.resolution.ambiguity?.options).toEqual([
      {
        key: 'pm',
        value: {
          kind: 'recurrence',
          rrule: 'FREQ=DAILY',
          start: '2027-01-07',
          time: { kind: 'clock', hour: 20, minute: 0 },
          first: '2027-01-07T18:00:00.000Z',
        },
      },
      {
        key: 'am',
        value: {
          kind: 'recurrence',
          rrule: 'FREQ=DAILY',
          start: '2027-01-08',
          time: { kind: 'clock', hour: 8, minute: 0 },
          first: '2027-01-08T06:00:00.000Z',
        },
      },
    ]);
    expect(result.series.time).toEqual({ kind: 'clock', hour: 20, minute: 0 });
    expect(result.series_options.map(({ key, series }) => [key, series.time])).toEqual([
      ['pm', { kind: 'clock', hour: 20, minute: 0 }],
      ['am', { kind: 'clock', hour: 8, minute: 0 }],
    ]);
    // Unlike a one-off R03 time, also when both readings are days away: the reading holds for every occurrence.
    const weekly = {
      raw: 'كل خميس الساعة 8',
      recurrence: every({ freq: 'weekly' as const, byday: ['thu' as const] }),
    };
    const monday = resolved(weekly, '2027-01-04T08:00:00Z');
    expect(monday.resolution.ambiguity?.options.map(({ key }) => key)).toEqual(['am', 'pm']);
    expect(firstAt(monday.first)).toBe('2027-01-07 08:00');
    // A qualified hour has one reading.
    const morning = resolved({ ...weekly, raw: 'كل خميس الساعة 8 الصبح' }, '2027-01-04T08:00:00Z');
    expect(morning.resolution.ambiguity).toBeNull();
  });

  test('a clock time of a series that the spring change skips is reported on its first occurrence', () => {
    const result = resolved(
      { raw: 'كل يوم نص الليل', part_of_day: 'midnight', recurrence: every({}) },
      '2027-04-29T12:00:00Z',
    );
    expect(wall(result.first.at!)).toBe('2027-04-30 01:00');
    expect(result.resolution.dst_shift).toBe('skipped');
  });

  test.each<[string, Partial<WhenSpec>, string]>([
    [
      'كل يوم لحد الخميس',
      { relation: 'by', anchor: 'weekday', weekday: 'thu' },
      'recurrence:relation:by',
    ],
    ['كل يوم آخر النهار', { part_of_day: 'work_end' }, 'recurrence:work_end'],
    [
      'كل يوم في رمضان',
      { anchor: 'hijri_event', hijri_event: 'ramadan' },
      'recurrence:anchor:hijri_event',
    ],
    [
      'كل يوم بعد يومين',
      { anchor: 'today', offset: { minutes: 0, hours: 0, days: 2, weeks: 0, months: 0 } },
      'recurrence:day_offset',
    ],
    [
      'كل يوم بساعة',
      { anchor: 'today', offset: { minutes: 0, hours: 1, days: 0, weeks: 0, months: 0 } },
      'recurrence:hours_on_day',
    ],
    [
      'كل سنة في رمضان ١',
      { anchor: 'date', date: { day: 1, month: 9, year: null, calendar: 'hijri' } },
      'recurrence:hijri_yearly',
    ],
    [
      'كل يوم من 15/3',
      { anchor: 'date', date: { day: 15, month: 3, year: null, calendar: 'gregorian' } },
      'recurrence:anchor:date',
    ],
  ])('R15 %s is not built yet', (raw, fields, feature) => {
    const freq = raw.includes('سنة') ? 'yearly' : 'daily';
    const result = resolveRecurrence(
      spec({ raw, recurrence: every({ freq }), ...fields }),
      context(NOW),
    );
    expect(result).toEqual({ ok: false, reason: 'not_implemented', feature });
  });

  test("refuses a spec that is not one, and a Jumu'ah series on another day", () => {
    expect(resolveRecurrence({ v: 2 }, context(NOW))).toEqual({
      ok: false,
      reason: 'invalid',
      issues: ['schema'],
    });
    expect(
      resolveRecurrence(spec({ raw: 'كل يوم', recurrence: every({ interval: 0 }) }), context(NOW)),
    ).toEqual({ ok: false, reason: 'invalid', issues: ['recurrence_out_of_range'] });
    expect(
      resolveRecurrence(spec({ raw: 'كل يوم' }), context(NOW), { text: 'كل يوم' }),
    ).toMatchObject({ ok: false, feature: 'recurrence:none' });
    expect(
      resolveRecurrence(spec({ raw: 'كل يوم', recurrence: every({}) }), context(NOW), {
        text: 'مفيش',
      }),
    ).toMatchObject({ ok: false, reason: 'invalid', issues: ['raw_not_found'] });
    expect(
      resolveRecurrence(
        spec({
          raw: 'كل خميس بعد الجمعة',
          part_of_day: 'after_jumuah',
          recurrence: every({ freq: 'weekly', byday: ['thu'] }),
        }),
        context(NOW),
      ),
    ).toMatchObject({ ok: false, feature: 'recurrence:jumuah_not_friday' });
  });
});

const compareIso = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

describe('R15 through resolveEgyptianExpression (F2.4 Behavior 1)', () => {
  // Thursday 7 Jan 2027, 10:00 Cairo.
  const NOW = '2027-01-07T08:00:00Z';
  const resolve = (fields: Partial<WhenSpec>, now = NOW) => {
    const result = resolveEgyptianExpression(spec(fields), context(now), {
      text: fields.raw ?? '',
    });
    if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
    return result.resolution;
  };

  test('R15 weekly «كل اتنين وخميس»: the rule, its first day and the whole-day time', () => {
    expect(
      resolve({
        raw: 'كل اتنين وخميس',
        recurrence: every({ freq: 'weekly', byday: ['mon', 'thu'] }),
      }),
    ).toEqual({
      value: {
        kind: 'recurrence',
        rrule: 'FREQ=WEEKLY;BYDAY=MO,TH',
        start: '2027-01-07',
        time: { kind: 'day' },
        first: '2027-01-07',
      },
      precision: 'day',
      rule: 'R15',
      confidence: 1,
      ambiguity: null,
      rollover_applied: false,
      dst_shift: null,
    });
  });

  test('R15 monthly «أول كل شهر الساعة 10 الصبح»: a clock time on the 1st', () => {
    expect(
      resolve({
        raw: 'أول كل شهر الساعة 10 الصبح',
        part_of_day: 'morning',
        recurrence: every({ freq: 'monthly', month_part: 'start' }),
      }),
    ).toMatchObject({
      value: {
        kind: 'recurrence',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=1',
        start: '2027-02-01',
        time: { kind: 'clock', hour: 10, minute: 0 },
        first: '2027-02-01T08:00:00.000Z',
      },
      precision: 'exact',
      rule: 'R15',
    });
  });

  test('R15 prayer-anchored «كل يوم بعد الفجر»: a daily rule with a Fajr anchor, not a clock time', () => {
    const resolution = resolve({
      raw: 'كل يوم بعد الفجر',
      part_of_day: 'after_fajr',
      recurrence: every({}),
    });
    expect(resolution.value).toMatchObject({
      kind: 'recurrence',
      rrule: 'FREQ=DAILY',
      start: '2027-01-08',
      time: { kind: 'prayer', anchor: { prayer: 'fajr', relation: 'after', offset_min: 30 } },
    });
    const first = resolution.value.kind === 'recurrence' ? resolution.value.first : '';
    expect(first).toBe(
      new Date(cairo(date('2027-01-08')).fajr.getTime() + 30 * 60_000).toISOString(),
    );
    expect(resolution.confidence).toBe(1);
  });

  test('R15 × R17 Ramadan-only «كل يوم بعد الفطار»: Maghrib + 45, confidence 1 in Ramadan, 0.6 outside', () => {
    const iftar = {
      raw: 'كل يوم بعد الفطار',
      part_of_day: 'after_iftar' as const,
      recurrence: every({}),
    };
    const inRamadan = resolve(iftar, '2027-02-10T08:00:00Z');
    expect(inRamadan).toMatchObject({
      rule: 'R15',
      confidence: 1,
      value: {
        rrule: 'FREQ=DAILY',
        start: '2027-02-10',
        time: { kind: 'prayer', anchor: { prayer: 'maghrib', relation: 'after', offset_min: 45 } },
      },
    });
    expect(resolve(iftar).confidence).toBe(0.6);
    // «السحور» uses the suhoor offset of `parts-of-day.ts`.
    expect(
      resolve(
        { raw: 'كل يوم السحور', part_of_day: 'suhoor', recurrence: every({}) },
        '2027-02-10T08:00:00Z',
      ).value,
    ).toMatchObject({
      time: {
        kind: 'prayer',
        anchor: { prayer: 'fajr', relation: 'before', offset_min: DEFAULT_SUHOOR_OFFSET_MIN },
      },
    });
  });

  test('refusals keep their reasons: a log, an impossible day, a Hijri event, an unknown raw', () => {
    const refused = (fields: Partial<WhenSpec>) =>
      resolveEgyptianExpression(spec(fields), context(NOW), { text: fields.raw ?? '' });
    expect(
      refused({ raw: 'كل يوم الصبح', role: 'log', part_of_day: 'morning', recurrence: every({}) }),
    ).toEqual({
      ok: false,
      reason: 'not_implemented',
      feature: 'recurrence:role:log',
    });
    expect(
      refused({
        raw: 'كل سنة 30/2',
        anchor: 'date',
        date: { day: 30, month: 2, year: null, calendar: 'gregorian' },
        recurrence: every({ freq: 'yearly' }),
      }),
    ).toEqual({ ok: false, reason: 'invalid', issues: ['recurrence_out_of_range'] });
    expect(
      refused({
        raw: 'كل سنة أول يوم رمضان',
        anchor: 'hijri_event',
        hijri_event: 'ramadan_start',
        recurrence: every({ freq: 'yearly' }),
      }),
    ).toMatchObject({ ok: false, feature: 'hijri_event_recurrence' });
    expect(
      resolveEgyptianExpression(spec({ raw: 'كل يوم', recurrence: every({}) }), context(NOW), {
        text: 'مفيش تاريخ',
      }),
    ).toEqual({ ok: false, reason: 'invalid', issues: ['raw_not_found'] });
  });
});
