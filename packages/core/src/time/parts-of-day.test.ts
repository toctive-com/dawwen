// SPDX-License-Identifier: AGPL-3.0-only
// Table tests of the prayer-anchored parts of the day (T2.4-03): F2.4 R02 and R17. Each title starts with its row id.
// The prayer times are the real ones of `core/time/prayer.ts` for Cairo (30.0444, 31.2357), pinned here as golden
// values (local, Africa/Cairo):
//   2027-01-09  Fajr 05:20 · Sunrise 06:52 · Dhuhr 12:02 · Asr 14:53 · Maghrib 17:12 · Isha 18:34
//   2027-01-10  Fajr 05:20 · Sunrise 06:52 · Dhuhr 12:02 · Asr 14:54 · Maghrib 17:13 · Isha 18:35   (Sunday)
//   2027-01-11  Fajr 05:20 · Sunrise 06:52 · Dhuhr 12:03 · Asr 14:55 · Maghrib 17:14 · Isha 18:36
//   2027-01-15  Fajr 05:21 · Sunrise 06:52 · Dhuhr 12:04 · Asr 14:58 · Maghrib 17:17 · Isha 18:39   (Friday)
//   2027-02-20  Fajr 05:04 · Sunrise 06:31 · Dhuhr 12:09 · Asr 15:22 · Maghrib 17:47 · Isha 19:05   (Ramadan 1448)
//   2027-02-21  Fajr 05:03
//   2027-04-04  Dhuhr 11:58                                                                         (F2.4 AC4)
//   2027-07-15  Fajr 04:21 · Dhuhr 13:01 · Maghrib 19:58 · Isha 21:29                               (summer time, +03)
import { describe, expect, test } from 'vitest';
import {
  type CalendarDay,
  type CalendarProvider,
  type HijriCalendar,
  resolveContext,
  type ResolveContextInput,
} from './context.js';
import {
  isPrayerAnchoredPart,
  isRamadanDay,
  OUTSIDE_RAMADAN_CONFIDENCE,
  PART_RULES,
  partOfDayOn,
} from './parts-of-day.js';
import { CAIRO, prayerTimes, prayerTimesAt } from './prayer.js';
import { type Resolution, type ResolveResult, resolveEgyptianExpression } from './resolve.js';
import { partOfDaySchema, type WhenPoint, type WhenSpec } from './when-spec.js';
import { type LocalDate, toLocal } from './zone.js';

const ZONE = 'Africa/Cairo';

const unused = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const hijri: HijriCalendar = { toHijri: unused('toHijri'), fromHijri: unused('fromHijri') };

const ramadanRow = (start: LocalDate, end: LocalDate, confirmed = false): CalendarDay => ({
  kind: 'ramadan',
  key: 'ramadan',
  name: 'رمضان',
  start,
  end,
  source: confirmed ? 'user' : 'computed',
  confirmed,
});

/** A `core/calendar` stub that holds the given rows and returns the ones touching the asked days. */
const calendarOf = (rows: CalendarDay[]): CalendarProvider => ({
  days: (from, to) =>
    rows.filter(
      (row) =>
        Date.UTC(row.start.year, row.start.month - 1, row.start.day) <=
          Date.UTC(to.year, to.month - 1, to.day) &&
        Date.UTC(from.year, from.month - 1, from.day) <=
          Date.UTC(row.end.year, row.end.month - 1, row.end.day),
    ),
});

/** Ramadan 1448 as computed for Egypt (02 §7.3: around 8 February 2027), 30 days. */
const RAMADAN_1448 = ramadanRow({ year: 2027, month: 2, day: 8 }, { year: 2027, month: 3, day: 9 });

const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({
    now: new Date(now),
    prayer_times: prayerTimesAt(CAIRO),
    hijri,
    calendar: calendarOf([RAMADAN_1448]),
    ...fields,
  });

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

const ok = (result: ResolveResult): Resolution => {
  if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
  return result.resolution;
};
const resolve = (fields: Partial<WhenSpec>, ctx: ReturnType<typeof context>) =>
  ok(resolveEgyptianExpression(spec(fields), ctx));

/** A Cairo wall time as the UTC ISO string the resolver stores (winter, +02:00, unless the offset is given). */
const cairo = (local: string, offset = '+02:00') => new Date(`${local}:00${offset}`).toISOString();
const instant = (local: string, offset?: string) => ({ kind: 'instant', at: cairo(local, offset) });
const wall = (iso: string) => {
  const local = toLocal(new Date(iso), ZONE);
  return `${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}`;
};
const offset = (fields: Partial<NonNullable<WhenSpec['offset']>>) => ({
  minutes: 0,
  hours: 0,
  days: 0,
  weeks: 0,
  months: 0,
  ...fields,
});

/** Sunday 2027-01-10, 10:00 in Cairo: after Fajr and sunrise, before Dhuhr. */
const SUN = '2027-01-10T10:00:00+02:00';

describe('R02 parts of the day without a day word: the next one, from the prayer times of Cairo', () => {
  const ctx = context(SUN);
  test.each<[string, WhenPoint['part_of_day'], string, [string, string] | null]>([
    // Fajr and 09:00 have passed at 10:00: tomorrow's.
    ['الصبح بدري', 'early_morning', '2027-01-11T05:20', ['2027-01-11T05:20', '2027-01-11T07:30']],
    ['الصبح', 'morning', '2027-01-11T09:00', null],
    ['الفجر', 'fajr', '2027-01-11T05:20', null],
    ['بعد الفجر', 'after_fajr', '2027-01-11T05:50', ['2027-01-11T05:20', '2027-01-11T06:52']],
    ['الضهر', 'dhuhr', '2027-01-10T12:02', null],
    ['الضهر', 'noon', '2027-01-10T12:02', null],
    ['بعد الضهر', 'after_dhuhr', '2027-01-10T12:32', ['2027-01-10T12:02', '2027-01-10T14:54']],
    ['العصرية', 'afternoon', '2027-01-10T12:32', ['2027-01-10T12:02', '2027-01-10T14:54']],
    ['العصر', 'asr', '2027-01-10T14:54', null],
    ['بعد العصر', 'after_asr', '2027-01-10T15:24', ['2027-01-10T14:54', '2027-01-10T17:13']],
    ['المغرب', 'maghrib', '2027-01-10T17:13', null],
    ['المسا', 'evening', '2027-01-10T17:13', null],
    ['بعد المغرب', 'after_maghrib', '2027-01-10T17:43', ['2027-01-10T17:13', '2027-01-10T18:35']],
    ['العشا', 'isha', '2027-01-10T18:35', null],
    ['بعد العشا', 'after_isha', '2027-01-10T19:05', ['2027-01-10T18:35', '2027-01-11T00:00']],
    ['بالليل', 'night', '2027-01-10T21:00', null],
    ['آخر الليل', 'late_night', '2027-01-10T23:30', null],
    ['نص الليل', 'midnight', '2027-01-11T00:00', null],
  ])('R02 «%s» (%s) → %s', (raw, part, at, window) => {
    const resolution = resolve({ raw, part_of_day: part }, ctx);
    expect(resolution).toMatchObject({
      value: instant(at),
      precision: 'exact',
      rule: 'R02',
      confidence: 1,
      ambiguity: null,
      rollover_applied: false,
      dst_shift: null,
    });
    expect(resolution.window).toEqual(
      window ? { start: cairo(window[0]), end: cairo(window[1]) } : undefined,
    );
  });

  test('R02 «قبل <صلاة>» is the adhan as a deadline, half an hour before it as a reminder', () => {
    const due = resolve({ raw: 'قبل المغرب', part_of_day: 'before_maghrib' }, ctx);
    expect(due.value).toEqual(instant('2027-01-10T17:13'));
    expect(due.window).toEqual({
      start: cairo('2027-01-10T16:43'),
      end: cairo('2027-01-10T17:13'),
    });
    const remind = resolve(
      { raw: 'فكرني قبل المغرب', role: 'remind', part_of_day: 'before_maghrib' },
      ctx,
    );
    expect(remind.value).toEqual(instant('2027-01-10T16:43'));
    const start = resolve({ raw: 'قبل العصر', role: 'start', part_of_day: 'before_asr' }, ctx);
    expect(start.value).toEqual(instant('2027-01-10T14:24'));
  });

  test.each<[WhenPoint['part_of_day'], string]>([
    ['before_fajr', '2027-01-11T05:20'],
    ['before_dhuhr', '2027-01-10T12:02'],
    ['before_isha', '2027-01-10T18:35'],
  ])('R02 %s as a deadline → %s', (part, at) => {
    expect(resolve({ raw: 'قبل', part_of_day: part }, ctx).value).toEqual(instant(at));
  });

  test('R02 before Fajr, «قبل الفجر» and «الفجر» are this night’s Fajr, the calendar date', () => {
    const night = context('2027-01-10T01:00:00+02:00');
    expect(resolve({ raw: 'قبل الفجر', part_of_day: 'before_fajr' }, night).value).toEqual(
      instant('2027-01-10T05:20'),
    );
    expect(resolve({ raw: 'الفجر', part_of_day: 'fajr' }, night).value).toEqual(
      instant('2027-01-10T05:20'),
    );
  });

  test('R02 a part said exactly at its time is that time, not the next day’s', () => {
    const atDhuhr = context('2027-01-10T12:02:00+02:00');
    expect(resolve({ raw: 'الضهر', part_of_day: 'dhuhr' }, atDhuhr).value).toEqual(
      instant('2027-01-10T12:02'),
    );
    const after = context('2027-01-10T12:03:00+02:00');
    expect(resolve({ raw: 'الضهر', part_of_day: 'dhuhr' }, after).value).toEqual(
      instant('2027-01-11T12:03'),
    );
  });
});

describe('F2.4 acceptance', () => {
  test('[F2.4-AC4] «بعد الضهر» on a day Dhuhr is 11:58 in Cairo is due at 12:28 local (±0)', () => {
    const ctx = context('2027-04-04T08:00:00+02:00');
    expect(wall(prayerTimes({ year: 2027, month: 4, day: 4 }).dhuhr.toISOString())).toBe('11:58');
    const resolution = resolve({ raw: 'بعد الضهر', part_of_day: 'after_dhuhr' }, ctx);
    expect(resolution.value).toEqual({ kind: 'instant', at: '2027-04-04T10:28:00.000Z' });
    expect(resolution.value.kind === 'instant' && wall(resolution.value.at)).toBe('12:28');
    expect(resolution).toMatchObject({ rule: 'R02', precision: 'exact' });
  });
});

describe('R02 on a day: day words, weekdays, offsets', () => {
  test('R02 «بكرة الصبح» is tomorrow 09:00; the part decides the rule, the day word the date', () => {
    expect(
      resolve({ raw: 'بكرة الصبح', anchor: 'tomorrow', part_of_day: 'morning' }, context(SUN)),
    ).toMatchObject({
      value: instant('2027-01-11T09:00'),
      rule: 'R02',
      rollover_applied: false,
    });
  });

  test('R02 «بكرة الصبح» before Fajr is the coming morning, and the rollover is reported (D-037)', () => {
    const ctx = context('2027-01-11T01:30:00+02:00');
    expect(
      resolve({ raw: 'بكرة الصبح', anchor: 'tomorrow', part_of_day: 'morning' }, ctx),
    ).toMatchObject({ value: instant('2027-01-11T09:00'), rollover_applied: true });
  });

  test('R02 «النهارده بعد المغرب» once it has passed is tomorrow’s', () => {
    const ctx = context('2027-01-10T18:00:00+02:00');
    expect(
      resolve({ raw: 'النهارده بعد المغرب', anchor: 'today', part_of_day: 'after_maghrib' }, ctx)
        .value,
    ).toEqual(instant('2027-01-11T17:44'));
  });

  test('R02 «الخميس بعد الضهر» is that Thursday’s Dhuhr + 30, next week’s once it has passed', () => {
    const thu = { raw: 'الخميس بعد الضهر', anchor: 'weekday', weekday: 'thu', qualifier: 'plain' };
    const sunday = resolve(
      { ...thu, part_of_day: 'after_dhuhr' } as Partial<WhenSpec>,
      context(SUN),
    );
    expect(sunday.value).toEqual(instant('2027-01-14T12:34'));
    expect(sunday.rule).toBe('R02');
    const late = resolve(
      { ...thu, part_of_day: 'after_dhuhr' } as Partial<WhenSpec>,
      context('2027-01-14T13:00:00+02:00'),
    );
    const nextDhuhr = prayerTimes({ year: 2027, month: 1, day: 21 }).dhuhr.getTime();
    expect(late.value).toEqual({
      kind: 'instant',
      at: new Date(nextDhuhr + 30 * 60_000).toISOString(),
    });
  });

  test('R02 an offset counts from the part: «بعد المغرب بساعة» is Maghrib + 1 h', () => {
    expect(
      resolve(
        { raw: 'بعد المغرب بساعة', part_of_day: 'maghrib', offset: offset({ hours: 1 }) },
        context(SUN),
      ).value,
    ).toEqual(instant('2027-01-10T18:13'));
  });

  test('R02 a near «الخميس الجاي بالليل» keeps R07’s ambiguity and confidence', () => {
    const resolution = resolve(
      {
        raw: 'الخميس الجاي بالليل',
        anchor: 'weekday',
        weekday: 'thu',
        qualifier: 'next',
        part_of_day: 'night',
      },
      context('2027-01-13T10:00:00+02:00'),
    );
    expect(resolution.value).toEqual(instant('2027-01-21T21:00'));
    expect(resolution.confidence).toBe(0.5);
    expect(resolution.ambiguity?.options.map((option) => option.value)).toEqual([
      instant('2027-01-14T21:00'),
      instant('2027-01-21T21:00'),
    ]);
  });

  test('R02 a time log of a part without a day word is the last one that has begun', () => {
    const ctx = context('2027-01-10T11:00:00+02:00');
    expect(
      resolve({ raw: 'قعدت بعد الضهر', role: 'log', part_of_day: 'after_dhuhr' }, ctx).value,
    ).toEqual(instant('2027-01-09T12:32'));
    // The log of one that has begun today stays today.
    expect(resolve({ raw: 'صحيت الفجر', role: 'log', part_of_day: 'fajr' }, ctx).value).toEqual(
      instant('2027-01-10T05:20'),
    );
    // «بعد صلاة الجمعة» said on Sunday as a log: the Friday before.
    expect(
      resolve({ raw: 'بعد صلاة الجمعة', role: 'log', part_of_day: 'after_jumuah' }, ctx).value,
    ).toEqual(instant('2027-01-08T12:47'));
  });

  test('R03 a spoken time with a part of the day is the clock rule’s, not R02', () => {
    const resolution = resolve({ raw: '8 الصبح', part_of_day: 'morning' }, context(SUN));
    expect(resolution).toMatchObject({ value: instant('2027-01-11T08:00'), rule: 'R03' });
  });

  test('R02 the fixed hours follow the clock in summer time; prayer times stay real instants', () => {
    const ctx = context('2027-07-15T10:00:00+03:00');
    expect(resolve({ raw: 'بعد الضهر', part_of_day: 'after_dhuhr' }, ctx).value).toEqual(
      instant('2027-07-15T13:31', '+03:00'),
    );
    expect(resolve({ raw: 'بالليل', part_of_day: 'night' }, ctx).value).toEqual(
      instant('2027-07-15T21:00', '+03:00'),
    );
  });

  test('R02 the prayer times are the user’s city’s, not Cairo’s', () => {
    const aswan = { latitude: 24.0889, longitude: 32.8998 };
    const ctx = context(SUN, { prayer_times: prayerTimesAt(aswan) });
    const dhuhr = prayerTimes({ year: 2027, month: 1, day: 10 }, aswan).dhuhr;
    expect(resolve({ raw: 'الضهر', part_of_day: 'dhuhr' }, ctx).value).toEqual({
      kind: 'instant',
      at: dhuhr.toISOString(),
    });
    expect(dhuhr.toISOString()).not.toBe(cairo('2027-01-10T12:02'));
  });
});

describe('R02 Friday prayer', () => {
  test('R02 «بعد صلاة الجمعة» on a Sunday is Friday’s Dhuhr + 45 min (F2.4 edge cases)', () => {
    const resolution = resolve(
      { raw: 'بعد صلاة الجمعة', part_of_day: 'after_jumuah' },
      context(SUN),
    );
    expect(resolution.value).toEqual(instant('2027-01-15T12:49'));
    expect(resolution.window).toEqual({
      start: cairo('2027-01-15T12:04'),
      end: cairo('2027-01-15T14:58'),
    });
  });

  test('R02 «صلاة الجمعة» is Friday’s Dhuhr; said Friday after it, next Friday’s', () => {
    expect(resolve({ raw: 'صلاة الجمعة', part_of_day: 'jumuah' }, context(SUN)).value).toEqual(
      instant('2027-01-15T12:04'),
    );
    const late = resolve(
      { raw: 'صلاة الجمعة', part_of_day: 'jumuah' },
      context('2027-01-15T13:00:00+02:00'),
    );
    expect(late.value).toEqual({
      kind: 'instant',
      at: prayerTimes({ year: 2027, month: 1, day: 22 }).dhuhr.toISOString(),
    });
  });

  test('R02 «الجمعة بعد الصلاة» with a Friday anchor', () => {
    expect(
      resolve(
        {
          raw: 'الجمعة بعد الصلاة',
          anchor: 'weekday',
          weekday: 'fri',
          qualifier: 'plain',
          part_of_day: 'after_jumuah',
        },
        context(SUN),
      ).value,
    ).toEqual(instant('2027-01-15T12:49'));
  });
});

describe('R17 Ramadan phrases', () => {
  /** Saturday 2027-02-20, the 13th day of Ramadan 1448 in the stub calendar. */
  const RAMADAN = '2027-02-20T10:00:00+02:00';

  test.each<[string, WhenPoint['part_of_day'], string, [string, string] | null]>([
    ['الفطار', 'iftar', '2027-02-20T17:47', null],
    ['بعد الفطار', 'after_iftar', '2027-02-20T18:32', ['2027-02-20T17:47', '2027-02-20T19:05']],
    ['قبل الفطار', 'before_iftar', '2027-02-20T16:47', ['2027-02-20T16:47', '2027-02-20T17:47']],
    ['التراويح', 'taraweeh', '2027-02-20T19:05', ['2027-02-20T19:05', '2027-02-20T20:35']],
    ['بعد التراويح', 'after_taraweeh', '2027-02-20T20:35', null],
    // The suhoor of the 20th (04:04) has passed at 10:00: the next one is before the Fajr of the 21st.
    ['السحور', 'suhoor', '2027-02-21T04:03', ['2027-02-21T04:03', '2027-02-21T05:03']],
  ])('R17 in Ramadan «%s» (%s) → %s, confidence 1', (raw, part, at, window) => {
    const resolution = resolve({ raw, part_of_day: part }, context(RAMADAN));
    expect(resolution).toMatchObject({
      value: instant(at),
      precision: 'exact',
      rule: 'R17',
      confidence: 1,
    });
    expect(resolution.window).toEqual(
      window ? { start: cairo(window[0]), end: cairo(window[1]) } : undefined,
    );
  });

  test('R17 outside Ramadan the phrases still resolve, with confidence 0.6', () => {
    const resolution = resolve({ raw: 'بعد الفطار', part_of_day: 'after_iftar' }, context(SUN));
    expect(resolution).toMatchObject({
      value: instant('2027-01-10T17:58'),
      rule: 'R17',
      confidence: OUTSIDE_RAMADAN_CONFIDENCE,
    });
  });

  test('R17 the day is looked up in core/calendar: an owner-shifted start moves the first iftar', () => {
    const firstDay = '2027-02-08T10:00:00+02:00';
    const computed = resolve({ raw: 'الفطار', part_of_day: 'iftar' }, context(firstDay));
    expect(computed.confidence).toBe(1);
    // The owner moved the start one day later (F7.2): the 8th is not Ramadan any more.
    const shifted = calendarOf([
      ramadanRow({ year: 2027, month: 2, day: 9 }, { year: 2027, month: 3, day: 10 }, true),
    ]);
    const moved = resolve(
      { raw: 'الفطار', part_of_day: 'iftar' },
      context(firstDay, { calendar: shifted }),
    );
    expect(moved.confidence).toBe(OUTSIDE_RAMADAN_CONFIDENCE);
    expect(moved.value).toEqual(computed.value);
  });

  test('R17 «بكرة بعد الفطار» on the last day of Ramadan is Eid’s evening, outside Ramadan', () => {
    const lastDay = context('2027-03-09T10:00:00+02:00');
    const today = resolve({ raw: 'بعد الفطار', part_of_day: 'after_iftar' }, lastDay);
    expect(today.confidence).toBe(1);
    const tomorrow = resolve(
      { raw: 'بكرة بعد الفطار', anchor: 'tomorrow', part_of_day: 'after_iftar' },
      lastDay,
    );
    expect(tomorrow.confidence).toBe(OUTSIDE_RAMADAN_CONFIDENCE);
  });

  test('R17 a near «الخميس الجاي» outside Ramadan keeps the lower of the two confidences', () => {
    const resolution = resolve(
      {
        raw: 'الخميس الجاي بعد الفطار',
        anchor: 'weekday',
        weekday: 'thu',
        qualifier: 'next',
        part_of_day: 'after_iftar',
      },
      context('2027-01-13T10:00:00+02:00'),
    );
    expect(resolution.confidence).toBe(0.5);
  });

  test('R17 the R02 parts never ask core/calendar', () => {
    const ctx = context(SUN, { calendar: { days: unused('calendar') } });
    expect(resolve({ raw: 'بعد الضهر', part_of_day: 'after_dhuhr' }, ctx).rule).toBe('R02');
  });
});

describe('R14 ranges with parts of the day', () => {
  test('R14 «من بعد الضهر للمغرب» is today from Dhuhr + 30 to Maghrib', () => {
    const resolution = resolve(
      {
        raw: 'من بعد الضهر للمغرب',
        relation: 'range',
        anchor: 'today',
        part_of_day: 'after_dhuhr',
        range_end: point({ raw: 'للمغرب', part_of_day: 'maghrib' }),
      },
      context(SUN),
    );
    expect(resolution).toMatchObject({
      rule: 'R14',
      precision: 'exact',
      value: { kind: 'range', start: cairo('2027-01-10T12:32'), end: cairo('2027-01-10T17:13') },
    });
  });

  test('R14 «من بعد العشا للسحور» ends before the next day’s Fajr', () => {
    const resolution = resolve(
      {
        raw: 'من بعد العشا للسحور',
        relation: 'range',
        anchor: 'today',
        part_of_day: 'after_isha',
        range_end: point({ raw: 'للسحور', part_of_day: 'suhoor' }),
      },
      context(SUN),
    );
    expect(resolution.value).toEqual({
      kind: 'range',
      start: cairo('2027-01-10T19:05'),
      end: cairo('2027-01-11T04:20'),
    });
  });

  test('R14 «من الحد للخميس بعد الضهر» ends on Thursday after Dhuhr', () => {
    const resolution = resolve(
      {
        raw: 'من الحد الصبح للخميس بعد الضهر',
        relation: 'range',
        anchor: 'weekday',
        weekday: 'sun',
        qualifier: 'plain',
        part_of_day: 'morning',
        range_end: point({
          raw: 'الخميس بعد الضهر',
          anchor: 'weekday',
          weekday: 'thu',
          part_of_day: 'after_dhuhr',
        }),
      },
      context('2027-01-09T10:00:00+02:00'),
    );
    expect(resolution.value).toEqual({
      kind: 'range',
      start: cairo('2027-01-10T09:00'),
      end: cairo('2027-01-14T12:34'),
    });
  });
});

describe('parts-of-day building blocks', () => {
  test('every part of the day but «آخر النهار» has a rule', () => {
    const parts = partOfDaySchema.options.filter(isPrayerAnchoredPart);
    expect(Object.keys(PART_RULES).sort()).toEqual([...parts].sort());
    expect(parts).not.toContain('work_end');
    expect(isPrayerAnchoredPart(null)).toBe(false);
    expect(isPrayerAnchoredPart('work_end')).toBe(false);
  });

  test('every R17 part is a Ramadan one and every R02 part is not', () => {
    const r17 = Object.entries(PART_RULES)
      .filter(([, rule]) => rule.rule === 'R17')
      .map(([part]) => part)
      .sort();
    expect(r17).toEqual(
      ['after_iftar', 'after_taraweeh', 'before_iftar', 'iftar', 'suhoor', 'taraweeh'].sort(),
    );
  });

  test('isRamadanDay ignores rows of other kinds and rows that do not cover the day', () => {
    const day = { year: 2027, month: 2, day: 20 };
    const holiday: CalendarDay = { ...RAMADAN_1448, kind: 'public_holiday', name: 'x' };
    // A provider that returns more than was asked must not make a day Ramadan.
    const loose: CalendarProvider = {
      days: () => [
        holiday,
        ramadanRow({ year: 2028, month: 1, day: 28 }, { year: 2028, month: 2, day: 26 }),
      ],
    };
    const ctx = context(SUN, { calendar: loose });
    expect(isRamadanDay(day, ctx)).toBe(false);
    expect(isRamadanDay(day, context(SUN))).toBe(true);
    expect(isRamadanDay({ year: 2027, month: 3, day: 10 }, context(SUN))).toBe(false);
  });

  test('partOfDayOn moves «صلاة الجمعة» to the Friday on or after the day', () => {
    const ctx = context(SUN);
    const friday = { year: 2027, month: 1, day: 15 };
    expect(partOfDayOn('jumuah', { year: 2027, month: 1, day: 10 }, ctx, 'due').date).toEqual(
      friday,
    );
    expect(partOfDayOn('jumuah', friday, ctx, 'due').date).toEqual(friday);
    expect(partOfDayOn('dhuhr', { year: 2027, month: 1, day: 10 }, ctx, 'due').date).toEqual({
      year: 2027,
      month: 1,
      day: 10,
    });
  });
});

describe('regressions from QA of T2.4-03', () => {
  test('R02 a passed part with an hour offset rolls to tomorrow: «بعد المغرب بساعة» at 21:00', () => {
    const ctx = context('2027-01-10T21:00:00+02:00');
    expect(
      resolve(
        { raw: 'بعد المغرب بساعة', part_of_day: 'maghrib', offset: offset({ hours: 1 }) },
        ctx,
      ).value,
    ).toEqual(instant('2027-01-11T18:14'));
    // Compared after the offset: Maghrib (17:13) has passed at 17:30, Maghrib + 1 h has not.
    const between = context('2027-01-10T17:30:00+02:00');
    expect(
      resolve(
        { raw: 'بعد المغرب بساعة', part_of_day: 'maghrib', offset: offset({ hours: 1 }) },
        between,
      ).value,
    ).toEqual(instant('2027-01-10T18:13'));
  });

  test('R14 a range without a day word rolls forward; a time log of one looks back', () => {
    const range = {
      raw: 'من بعد الضهر للمغرب',
      relation: 'range' as const,
      part_of_day: 'after_dhuhr' as const,
      range_end: point({ raw: 'للمغرب', part_of_day: 'maghrib' }),
    };
    expect(resolve(range, context('2027-01-10T20:00:00+02:00')).value).toEqual({
      kind: 'range',
      start: cairo('2027-01-11T12:33'),
      end: cairo('2027-01-11T17:14'),
    });
    expect(resolve({ ...range, role: 'log' }, context('2027-01-10T11:00:00+02:00')).value).toEqual({
      kind: 'range',
      start: cairo('2027-01-09T12:32'),
      end: cairo('2027-01-09T17:12'),
    });
  });

  test('R17 taraweeh belongs to the next fasting day: the eve of Ramadan is in, the eve of Eid is out', () => {
    for (const part of ['taraweeh', 'after_taraweeh'] as const) {
      const eve = resolve(
        { raw: 'التراويح', part_of_day: part },
        context('2027-02-07T10:00:00+02:00'),
      );
      expect(eve.confidence).toBe(1);
      const eidEve = resolve(
        { raw: 'التراويح', part_of_day: part },
        context('2027-03-09T10:00:00+02:00'),
      );
      expect(eidEve.confidence).toBe(OUTSIDE_RAMADAN_CONFIDENCE);
    }
    // Iftar keeps its own day: the last day of Ramadan is in.
    expect(
      resolve({ raw: 'الفطار', part_of_day: 'iftar' }, context('2027-03-09T10:00:00+02:00'))
        .confidence,
    ).toBe(1);
  });

  test('R02 «فكرني قبل المغرب» inside the half hour before the adhan is now, not tomorrow', () => {
    const ctx = context('2027-01-09T16:50:00+02:00');
    const remind = {
      raw: 'فكرني قبل المغرب',
      role: 'remind' as const,
      part_of_day: 'before_maghrib' as const,
    };
    expect(resolve(remind, ctx).value).toEqual(instant('2027-01-09T16:50'));
    // Once the adhan has passed it is tomorrow's half hour before it.
    expect(resolve(remind, context('2027-01-09T17:20:00+02:00')).value).toEqual(
      instant('2027-01-10T16:43'),
    );
    // As a deadline it is still today's adhan.
    expect(resolve({ ...remind, role: 'due' }, ctx).value).toEqual(instant('2027-01-09T17:12'));
  });

  test('R02 a time log of «بعد الضهر» said once its window has begun is today’s, capped at now', () => {
    const ctx = context('2027-01-10T12:15:00+02:00');
    expect(
      resolve({ raw: 'قعدت بعد الضهر', role: 'log', part_of_day: 'after_dhuhr' }, ctx).value,
    ).toEqual(instant('2027-01-10T12:15'));
  });

  test('a time log never resolves after it was said, whatever the rule', () => {
    const ctx = context('2027-01-10T16:00:00+02:00');
    // R14: «قعدت النهارده من ٣ لـ٥» said at 16:00 ends now.
    expect(
      resolve(
        {
          raw: 'النهارده من 3 لـ5',
          role: 'log',
          relation: 'range',
          anchor: 'today',
          time: { hour: 3, minute: 0, clock: '12h_spoken' },
          range_end: point({ raw: '5', time: { hour: 5, minute: 0, clock: '12h_spoken' } }),
        },
        ctx,
      ).value,
    ).toEqual({ kind: 'range', start: cairo('2027-01-10T15:00'), end: cairo('2027-01-10T16:00') });
    // R02 with a day word: «النهارده بالليل» as a log said at 16:00 is now, not 21:00.
    expect(
      resolve({ raw: 'النهارده بالليل', role: 'log', anchor: 'today', part_of_day: 'night' }, ctx)
        .value,
    ).toEqual(instant('2027-01-10T16:00'));
    // R03 bare hour: a log looks back, so «الساعة 9» at 16:00 is 09:00 today, at 08:00 21:00 yesterday.
    const nine = {
      raw: 'الساعة 9',
      role: 'log' as const,
      time: { hour: 9, minute: 0, clock: '12h_spoken' as const },
    };
    expect(resolve(nine, ctx)).toMatchObject({
      value: instant('2027-01-10T09:00'),
      rule: 'R03',
      ambiguity: null,
    });
    expect(resolve(nine, context('2027-01-10T08:00:00+02:00'))).toMatchObject({
      value: instant('2027-01-09T21:00'),
      ambiguity: null,
    });
    // Under `ask` the two choices are the two most recent past readings, in the order of the clock.
    const asked = resolve(
      nine,
      context('2027-01-10T16:00:00+02:00', { time_prefs: { bare_hour_policy: 'ask' } }),
    );
    expect(asked.value).toEqual(instant('2027-01-10T09:00'));
    expect(asked.confidence).toBe(0.6);
    expect(asked.ambiguity?.options).toEqual([
      { key: 'pm', value: instant('2027-01-09T21:00') },
      { key: 'am', value: instant('2027-01-10T09:00') },
    ]);
    // Under `waking_window` both are asked only when both are within 18 h: at 22:00, 21:00 (1 h) and 09:00 (13 h).
    const late = resolve(nine, context('2027-01-10T22:00:00+02:00'));
    expect(late.value).toEqual(instant('2027-01-10T21:00'));
    expect(late.ambiguity?.options.map((option) => option.value)).toEqual([
      instant('2027-01-10T09:00'),
      instant('2027-01-10T21:00'),
    ]);
    // The safety net: «النهارده الساعة 9» logged at 08:00 under `ask` has only readings still ahead today; both cap
    // to now and merge, so nothing is left to ask.
    const ahead = resolve(
      { ...nine, raw: 'النهارده الساعة 9', anchor: 'today' },
      context('2027-01-10T08:00:00+02:00', { time_prefs: { bare_hour_policy: 'ask' } }),
    );
    expect(ahead.value).toEqual(instant('2027-01-10T08:00'));
    expect(ahead.ambiguity).toBeNull();
    // A log that no rule resolves yet is passed through untouched.
    expect(
      resolveEgyptianExpression(
        spec({
          raw: 'كل يوم الصبح',
          role: 'log',
          part_of_day: 'morning',
          recurrence: { freq: 'daily', interval: 1, byday: [], bymonthday: null, month_part: null },
        }),
        ctx,
      ),
    ).toMatchObject({ ok: false, reason: 'not_implemented' });
    // Readings still in the past stay a choice: «النهارده الساعة 8» logged at 22:00 under `ask` is 08:00 or 20:00.
    const past = resolve(
      {
        raw: 'النهارده الساعة 8',
        role: 'log',
        anchor: 'today',
        time: { hour: 8, minute: 0, clock: '12h_spoken' },
      },
      context('2027-01-10T22:00:00+02:00', { time_prefs: { bare_hour_policy: 'ask' } }),
    );
    expect(past.ambiguity?.options.map((option) => option.value)).toEqual([
      instant('2027-01-10T08:00'),
      instant('2027-01-10T20:00'),
    ]);
    // A past time is kept as it is, and the same spec as a deadline is not capped.
    expect(
      resolve({ raw: 'الضهر', role: 'log', anchor: 'today', part_of_day: 'dhuhr' }, ctx).value,
    ).toEqual(instant('2027-01-10T12:02'));
    expect(
      resolve({ raw: 'النهارده بالليل', anchor: 'today', part_of_day: 'night' }, ctx).value,
    ).toEqual(instant('2027-01-10T21:00'));
  });
});

describe('R16 Hijri days with a part of the day (T2.4-05 × T2.4-03)', () => {
  const EID_FITR_1448: CalendarDay = {
    kind: 'eid_fitr',
    key: 'eid_fitr',
    name: 'عيد الفطر',
    start: { year: 2027, month: 3, day: 10 },
    end: { year: 2027, month: 3, day: 12 },
    source: 'computed',
    confirmed: false,
  };
  const ctx = context(SUN, { calendar: calendarOf([RAMADAN_1448, EID_FITR_1448]) });
  const hijri = (fields: Partial<WhenSpec>) =>
    resolveEgyptianExpression(spec({ anchor: 'hijri_event', ...fields }), ctx);

  test('R17 «أول يوم رمضان بعد الفطار» is Maghrib + 45 on the first day, flagged as computed', () => {
    const resolution = ok(
      hijri({
        raw: 'أول يوم رمضان بعد الفطار',
        hijri_event: 'ramadan_start',
        part_of_day: 'after_iftar',
      }),
    );
    const maghrib = prayerTimes({ year: 2027, month: 2, day: 8 }).maghrib;
    expect(resolution).toMatchObject({
      value: { kind: 'instant', at: new Date(maghrib.getTime() + 45 * 60_000).toISOString() },
      precision: 'exact',
      rule: 'R17',
      confidence: 1,
      ambiguity: null,
      calendar_unconfirmed: 'computed',
    });
    expect(resolution.window?.start).toBe(maghrib.toISOString());
  });

  test('R17 «التراويح أول يوم رمضان» belongs to the next fast, still Ramadan; R02 on Eid is plain', () => {
    expect(
      ok(
        hijri({
          raw: 'التراويح أول يوم رمضان',
          hijri_event: 'ramadan_start',
          part_of_day: 'taraweeh',
        }),
      ).confidence,
    ).toBe(1);
    // The iftar of the first day of Eid is outside Ramadan: R17 at 0.6.
    expect(
      ok(hijri({ raw: 'فطار أول يوم العيد', hijri_event: 'eid_fitr', part_of_day: 'iftar' })),
    ).toMatchObject({ rule: 'R17', confidence: OUTSIDE_RAMADAN_CONFIDENCE });
    expect(
      ok(hijri({ raw: 'العيد بعد المغرب', hijri_event: 'eid_fitr', part_of_day: 'after_maghrib' })),
    ).toMatchObject({
      rule: 'R02',
      value: {
        kind: 'instant',
        at: new Date(
          prayerTimes({ year: 2027, month: 3, day: 10 }).maghrib.getTime() + 30 * 60_000,
        ).toISOString(),
      },
    });
  });

  const refused = (feature: string) => ({ ok: false, reason: 'not_implemented', feature });

  test('R16 «بعد العيد» is a loose week, so a part of the day on it is refused, not made exact', () => {
    expect(
      hijri({
        raw: 'بعد العيد بعد المغرب',
        relation: 'after',
        hijri_event: 'eid_fitr',
        part_of_day: 'after_maghrib',
      }),
    ).toEqual(refused('hijri_event_with_time'));
    // With an offset in days it is one day again: «بعد العيد بيومين بعد المغرب».
    expect(
      ok(
        hijri({
          raw: 'بعد العيد بيومين بعد المغرب',
          relation: 'after',
          hijri_event: 'eid_fitr',
          part_of_day: 'after_maghrib',
          offset: offset({ days: 2 }),
        }),
      ),
    ).toMatchObject({ rule: 'R02', precision: 'exact' });
  });

  test('R16 a part already over on the event’s day is refused, never a past instant', () => {
    const late = (now: string) =>
      context(now, { calendar: calendarOf([RAMADAN_1448, EID_FITR_1448]) });
    for (const role of ['remind', 'due', 'start'] as const) {
      expect(
        resolveEgyptianExpression(
          spec({
            raw: 'أول يوم رمضان بعد الفطار',
            role,
            anchor: 'hijri_event',
            hijri_event: 'ramadan_start',
            part_of_day: 'after_iftar',
          }),
          late('2027-02-08T22:00:00+02:00'),
        ),
      ).toEqual(refused('hijri_event_part_passed'));
    }
    expect(
      resolveEgyptianExpression(
        spec({
          raw: 'العيد بعد المغرب',
          role: 'remind',
          anchor: 'hijri_event',
          hijri_event: 'eid_fitr',
          part_of_day: 'after_maghrib',
        }),
        late('2027-03-10T22:00:00+02:00'),
      ),
    ).toEqual(refused('hijri_event_part_passed'));
    // Earlier the same day it is still ahead.
    expect(
      ok(
        resolveEgyptianExpression(
          spec({
            raw: 'أول يوم رمضان بعد الفطار',
            role: 'remind',
            anchor: 'hijri_event',
            hijri_event: 'ramadan_start',
            part_of_day: 'after_iftar',
          }),
          late('2027-02-08T12:00:00+02:00'),
        ),
      ).value.kind,
    ).toBe('instant');
  });

  test('R16 a time log, a range or a recurrence of a Hijri event with a part is refused', () => {
    expect(
      hijri({
        raw: 'فطرت أول يوم رمضان بعد المغرب',
        role: 'log',
        hijri_event: 'ramadan_start',
        part_of_day: 'after_maghrib',
      }),
    ).toEqual(refused('hijri_event_with_time'));
    expect(
      hijri({
        raw: 'من أول يوم رمضان بعد الفطار للعيد',
        relation: 'range',
        hijri_event: 'ramadan_start',
        part_of_day: 'after_iftar',
        range_end: point({ raw: 'للعيد', anchor: 'hijri_event', hijri_event: 'eid_fitr' }),
      }),
    ).toEqual(refused('hijri_event_with_time'));
    expect(
      hijri({
        raw: 'كل سنة أول يوم رمضان بعد الفطار',
        hijri_event: 'ramadan_start',
        part_of_day: 'after_iftar',
        recurrence: { freq: 'yearly', interval: 1, byday: [], bymonthday: null, month_part: null },
      }),
    ).toEqual(refused('hijri_event_with_time'));
  });

  test('R16 a span, a clock time or «آخر النهار» with a Hijri event is not built yet', () => {
    for (const fields of [
      {
        raw: 'في رمضان بعد الفطار',
        hijri_event: 'ramadan' as const,
        part_of_day: 'after_iftar' as const,
      },
      {
        raw: 'أول يوم رمضان الساعة 5',
        hijri_event: 'ramadan_start' as const,
        time: { hour: 5, minute: 0, clock: '12h_spoken' as const },
      },
      {
        raw: 'أول يوم رمضان آخر النهار',
        hijri_event: 'ramadan_start' as const,
        part_of_day: 'work_end' as const,
      },
    ]) {
      expect(hijri(fields)).toEqual({
        ok: false,
        reason: 'not_implemented',
        feature: 'hijri_event_with_time',
      });
    }
    // An event beyond the calendar keeps its own answer.
    expect(
      hijri({ raw: 'عيد الأضحى بعد الضهر', hijri_event: 'eid_adha', part_of_day: 'after_dhuhr' }),
    ).toMatchObject({ ok: false, feature: 'hijri_event_beyond_calendar' });
  });
});
