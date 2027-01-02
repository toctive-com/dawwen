// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { resolveContext, type ResolveContextInput } from './context.js';
import { type Resolution, resolveEgyptianExpression } from './resolve.js';
import {
  type ClockQualifier,
  clockReadings,
  parseSpokenTime,
  qualifierOfPartOfDay,
  type SpokenTime,
  spokenTimeOf,
} from './spoken-time.js';
import type { PartOfDay, WhenSpec } from './when-spec.js';

/** «HH:MM» of every reading R03 keeps. */
const readings = (raw: string) => {
  const time = parseSpokenTime(raw);
  if (!time) throw new Error(`no time in ${raw}`);
  return clockReadings(time).map(({ minute_of_day: minutes }) => {
    const hour = String(Math.floor(minutes / 60)).padStart(2, '0');
    return `${hour}:${String(minutes % 60).padStart(2, '0')}`;
  });
};

describe('parseSpokenTime: the words of a time', () => {
  test.each([
    // [raw, hour said, minutes from it]
    ['ستة إلا ربع', 6, -15],
    ['اتنين ونص', 2, 30],
    ['تلاتة وربع', 3, 15],
    ['أربعة وتلت', 4, 20],
    ['سبعة إلا تلت', 7, -20],
    ['خمسة وخمسة', 5, 5],
    ['عشرة وعشرة', 10, 10],
    ['تمانية إلا خمسة', 8, -5],
    ['تسعة إلا عشرة', 9, -10],
    ['اتنين ونص إلا خمسة', 2, 25],
    ['اتنين ونص وخمسة', 2, 35],
    ['أربعة وخمسة وعشرين', 4, 25],
    ['واحدة وعشرين', 1, 20],
    ['حداشر ونصف', 11, 30],
    ['اتناشر وثلث', 12, 20],
    ['الساعة خمسة و10 دقايق', 5, 10],
    ['الساعه ٥ و١٠ دقائق', 5, 10],
  ])('Arabic «%s» is hour %i, %i min', (raw, hour, offset) => {
    expect(parseSpokenTime(raw)).toMatchObject({ hour, offset_min: offset, clock: '12h_spoken' });
  });

  test.each([
    ['sa3a 6 ella rob3', 6, -15],
    ['el sa3a setta ella rob3', 6, -15],
    ['etnein w nos', 2, 30],
    ['5 w nos', 5, 30],
    ['talata wi rob3', 3, 15],
    ['sab3a illa telt', 7, -20],
    ['wa7da w 3ashra', 1, 10],
    ['7edashar w noss', 11, 30],
  ])('Franco «%s» is hour %i, %i min', (raw, hour, offset) => {
    expect(parseSpokenTime(raw)).toMatchObject({ hour, offset_min: offset });
  });

  test.each([
    ['half past five', 5, 30],
    ['quarter to six', 6, -15],
    ['quarter past two', 2, 15],
    ['ten to eight', 8, -10],
    ['twenty past one', 1, 20],
    ['five thirty', 5, 30],
    ['seven forty-five', 7, 45],
    ['at 8', 8, 0],
    ["5 o'clock", 5, 0],
    ['5:30', 5, 30],
  ])('English «%s» is hour %i, %i min', (raw, hour, offset) => {
    expect(parseSpokenTime(raw)).toMatchObject({ hour, offset_min: offset });
  });

  test('Eastern and Western digits read alike (R03), with or without a space or «:»', () => {
    for (const [eastern, western] of [
      ['الساعة ٥', 'الساعة 5'],
      ['الساعة٥', 'الساعة5'],
      ['الساعة ٥:٣٠', 'الساعة 5:30'],
      ['۵ ونص', '5 ونص'],
    ] as const) {
      expect(parseSpokenTime(eastern)).toEqual(parseSpokenTime(western));
      expect(parseSpokenTime(western)).not.toBeNull();
    }
    expect(parseSpokenTime('الساعة ٥:٣٠')).toMatchObject({ hour: 5, offset_min: 30 });
  });

  test('the 24-hour clock: past 12, a leading zero, 0, and the words noon and midnight', () => {
    expect(parseSpokenTime('الساعة 17:30')).toMatchObject({
      hour: 17,
      offset_min: 30,
      clock: '24h',
    });
    expect(parseSpokenTime('الساعة ١٤')).toMatchObject({ hour: 14, clock: '24h' });
    expect(parseSpokenTime('08:15')).toMatchObject({ hour: 8, offset_min: 15, clock: '24h' });
    expect(parseSpokenTime('0:30')).toMatchObject({ hour: 0, clock: '24h' });
    expect(parseSpokenTime('noon')).toMatchObject({ hour: 12, clock: '24h' });
    expect(parseSpokenTime('at midnight')).toMatchObject({ hour: 0, clock: '24h' });
    // A 24-hour time needs no qualifier, and a qualifier said with it is dropped.
    expect(parseSpokenTime('الساعة 17 بالليل')).toMatchObject({ hour: 17, qualifier: null });
  });

  test.each<[string, ClockQualifier]>([
    ['8 الصبح', 'morning'],
    ['الساعة 8 الصباح', 'morning'],
    ['5 الفجر', 'morning'],
    ['11 قبل الضهر', 'morning'],
    ['12 الضهر', 'noon'],
    ['الساعة 3 بعد الضهر', 'pm'],
    ['4 العصر', 'pm'],
    ['6 المغرب', 'evening'],
    ['9 مساءً', 'evening'],
    ['الساعة 8 بالمسا', 'evening'],
    ['9 العشا', 'evening'],
    ['10 بالليل', 'night'],
    ['2 بليل', 'night'],
    ['el sa3a 8 el sob7', 'morning'],
    ['sa3a 3 ba3d el dohr', 'pm'],
    ['10 bel leil', 'night'],
    ['5pm', 'pm'],
    ['7 a.m.', 'am'],
    ['eight in the morning', 'morning'],
    ['nine at night', 'night'],
  ])('«%s» carries the qualifier %s', (raw, qualifier) => {
    expect(parseSpokenTime(raw)?.qualifier).toBe(qualifier);
  });

  test('the time is found inside a longer phrase, with the words that made it', () => {
    expect(parseSpokenTime('بكرة الساعة 9 الصبح')).toMatchObject({
      hour: 9,
      qualifier: 'morning',
      text: 'الساعه 9',
    });
    expect(parseSpokenTime('الخميس الساعة ستة إلا ربع')).toMatchObject({
      hour: 6,
      offset_min: -15,
      text: 'الساعه سته الا ربع',
    });
    expect(parseSpokenTime('الساعة 10 بالظبط')?.text).toBe('الساعه 10 بالظبط');
  });

  test('a number that nothing marks as an hour is not a time', () => {
    for (const raw of [
      '5 مارس',
      'يوم 5',
      'كمان ساعتين',
      '5 دقايق',
      'خمس دقايق',
      'الخميس 5',
      'بعد الضهر',
      'نص الليل',
      'الساعة 25',
      '5:75',
      'quarter',
      '',
    ]) {
      expect(parseSpokenTime(raw), raw).toBeNull();
    }
  });

  test('a count of days, weeks, months or hours is not an hour, even before a part of the day', () => {
    for (const raw of [
      'بعد العيد بـ 3 أيام الصبح',
      'قبل رمضان ب 3 ايام بالليل',
      'بعد 3 ايام الصبح',
      'بعد 2 اسبوع الصبح',
      'بعد 2 شهر بالليل',
      'كمان 3 ساعات بالليل',
      'ba3d 3 ayam el sob7',
      'in 3 days in the morning',
      'after 2 weeks at night',
    ]) {
      expect(parseSpokenTime(raw), raw).toBeNull();
    }
    // A marked hour after the count still counts.
    expect(parseSpokenTime('بعد 3 ايام الساعة 5')).toMatchObject({ hour: 5 });
  });

  test('«نص الليل» and «آخر الليل» are parts of the day of their own (R02), not a qualifier', () => {
    expect(parseSpokenTime('الساعة 9 نص الليل')?.qualifier).toBeNull();
    expect(parseSpokenTime('الساعة 3 آخر الليل')?.qualifier).toBeNull();
    expect(parseSpokenTime('الساعة 3 الليل')?.qualifier).toBe('night');
  });

  test('a bare hour word or digit alone is read as a time, since `raw` is already a time phrase', () => {
    expect(parseSpokenTime('خمسة')).toMatchObject({ hour: 5, offset_min: 0 });
    expect(parseSpokenTime('8')).toMatchObject({ hour: 8, offset_min: 0 });
  });

  test('«و نص و نص» is not 60 minutes, and «الا ربع و خمسة» is read only to the first minutes', () => {
    expect(parseSpokenTime('الساعة 5 و نص و نص')?.offset_min).toBe(30);
    expect(parseSpokenTime('الساعة 5 إلا ربع وخمسة')?.offset_min).toBe(-15);
  });
});

describe('clockReadings: R03 under the waking window', () => {
  test('[F2.4-AC1] the edge case «ستة إلا ربع» / «اتنين ونص» is 17:45 / 14:30', () => {
    expect(readings('ستة إلا ربع')).toEqual(['17:45']);
    expect(readings('اتنين ونص')).toEqual(['14:30']);
  });

  test('1–6 are afternoon, 12 is noon, 7–11 keep both readings', () => {
    expect(readings('الساعة 1')).toEqual(['13:00']);
    expect(readings('الساعة 6')).toEqual(['18:00']);
    expect(readings('الساعة 12')).toEqual(['12:00']);
    expect(readings('واحدة إلا ربع')).toEqual(['12:45']);
    expect(readings('اتناشر إلا ربع')).toEqual(['11:45']);
    expect(readings('الساعة 7')).toEqual(['07:00', '19:00']);
    expect(readings('حداشر ونص')).toEqual(['11:30', '23:30']);
    // The window is checked on the hour said: «سبعة إلا ربع» keeps 06:45 like «سبعة» keeps 07:00.
    expect(readings('سبعة إلا ربع')).toEqual(['06:45', '18:45']);
  });

  test('a qualifier leaves one reading', () => {
    expect(readings('8 الصبح')).toEqual(['08:00']);
    expect(readings('8 بالليل')).toEqual(['20:00']);
    expect(readings('2 بالليل')).toEqual(['02:00']);
    expect(readings('5 بالليل')).toEqual(['17:00']);
    expect(readings('الساعة 12 بالليل')).toEqual(['00:00']);
    expect(readings('12 المسا')).toEqual(['00:00']);
    expect(readings('12 الصبح')).toEqual(['12:00']);
    expect(readings('12 الضهر')).toEqual(['12:00']);
    expect(readings('11 الضهر')).toEqual(['11:00']);
    expect(readings('2 الضهر')).toEqual(['14:00']);
    expect(readings('12 pm')).toEqual(['12:00']);
    expect(readings('12 am')).toEqual(['00:00']);
    expect(readings('9 am')).toEqual(['09:00']);
    expect(readings('9 المغرب')).toEqual(['21:00']);
    expect(readings('اتناشر إلا ربع بالليل')).toEqual(['23:45']);
  });

  test('the 24-hour clock has one reading', () => {
    expect(readings('الساعة 17:30')).toEqual(['17:30']);
    expect(readings('midnight')).toEqual(['00:00']);
  });

  test.each<[PartOfDay | null, ClockQualifier | null]>([
    ['early_morning', 'morning'],
    ['fajr', 'morning'],
    ['before_dhuhr', 'morning'],
    ['dhuhr', 'noon'],
    ['noon', 'noon'],
    ['after_dhuhr', 'pm'],
    ['asr', 'pm'],
    ['before_maghrib', 'pm'],
    ['maghrib', 'evening'],
    ['after_isha', 'evening'],
    ['late_night', 'night'],
    ['suhoor', 'night'],
    ['midnight', 'night'],
    ['jumuah', 'noon'],
    ['work_end', null],
    [null, null],
  ])('part_of_day %s qualifies a time as %s', (part, qualifier) => {
    expect(qualifierOfPartOfDay(part)).toBe(qualifier);
  });
});

// The resolver: R03 with the clock injected. Cairo is UTC+2 in January.
const fail = (name: string) => () => {
  throw new Error(`${name} was not expected`);
};
const context = (now: string, fields: Partial<ResolveContextInput> = {}) =>
  resolveContext({
    now: new Date(now),
    prayer_times: fail('prayer_times'),
    hijri: { toHijri: fail('toHijri'), fromHijri: fail('fromHijri') },
    calendar: { days: fail('calendar') },
    ...fields,
  });

const spec = (raw: string, fields: Partial<WhenSpec> = {}): WhenSpec => ({
  raw,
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
  v: 1,
  role: 'due',
  relation: 'on',
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'bare_hour',
  ...fields,
});

const resolve = (raw: string, now: string, fields: Partial<WhenSpec> = {}, input = {}) => {
  const result = resolveEgyptianExpression(spec(raw, fields), context(now, input));
  if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
  return result.resolution;
};
const at = (resolution: Resolution) =>
  resolution.value.kind === 'instant' ? resolution.value.at : null;

describe('R03 in the resolver', () => {
  test('[F2.4-AC1] «الساعة 5» and «الساعة ٥» at 10:00 are 17:00 today, exact and sure', () => {
    for (const raw of ['الساعة 5', 'الساعة ٥']) {
      expect(resolve(raw, '2027-01-10T10:00:00+02:00')).toEqual({
        value: { kind: 'instant', at: '2027-01-10T15:00:00.000Z' },
        precision: 'exact',
        rule: 'R03',
        confidence: 1,
        ambiguity: null,
        rollover_applied: false,
        dst_shift: null,
      });
    }
  });

  test('[F2.4-AC1] «ستة إلا ربع» / «اتنين ونص» / «sa3a 6 ella rob3» / «half past two»', () => {
    const now = '2027-01-10T10:00:00+02:00';
    expect(at(resolve('ستة إلا ربع', now))).toBe('2027-01-10T15:45:00.000Z');
    expect(at(resolve('sa3a 6 ella rob3', now))).toBe('2027-01-10T15:45:00.000Z');
    expect(at(resolve('اتنين ونص', now))).toBe('2027-01-10T12:30:00.000Z');
    expect(at(resolve('half past two', now))).toBe('2027-01-10T12:30:00.000Z');
  });

  test('a time already past today is tomorrow', () => {
    expect(at(resolve('الساعة 5', '2027-01-10T18:00:00+02:00'))).toBe('2027-01-11T15:00:00.000Z');
    expect(at(resolve('الساعة 5', '2027-01-10T17:00:00+02:00'))).toBe('2027-01-10T15:00:00.000Z');
  });

  test('7–11 far from both readings: the nearer one, no question', () => {
    // At 10:00, «8» is 20:00 today (10 h) or 08:00 tomorrow (22 h): only one is within 18 h.
    const resolution = resolve('الساعة 8', '2027-01-10T10:00:00+02:00');
    expect(at(resolution)).toBe('2027-01-10T18:00:00.000Z');
    expect(resolution.confidence).toBe(1);
    expect(resolution.ambiguity).toBeNull();
    // At 21:00, «8» is 08:00 tomorrow (11 h) or 20:00 tomorrow (23 h).
    expect(at(resolve('الساعة 8', '2027-01-10T21:00:00+02:00'))).toBe('2027-01-11T06:00:00.000Z');
  });

  test('[F2.4-AC1] 7–11 with both readings within 18 h: the nearer one, asked, confidence 0.6', () => {
    // At 06:00, «8» is 08:00 (2 h) or 20:00 (14 h).
    const resolution = resolve('الساعة 8', '2027-01-10T06:00:00+02:00');
    expect(resolution).toMatchObject({
      value: { kind: 'instant', at: '2027-01-10T06:00:00.000Z' },
      rule: 'R03',
      confidence: 0.6,
      ambiguity: {
        options: [
          { key: 'am', value: { kind: 'instant', at: '2027-01-10T06:00:00.000Z' } },
          { key: 'pm', value: { kind: 'instant', at: '2027-01-10T18:00:00.000Z' } },
        ],
      },
    });
    // At 16:00, «حداشر» is 23:00 (7 h) or 11:00 tomorrow (19 h): not asked. At 18:00, both are within 18 h.
    expect(resolve('حداشر', '2027-01-10T16:00:00+02:00').ambiguity).toBeNull();
    const evening = resolve('حداشر', '2027-01-10T18:00:00+02:00');
    expect(at(evening)).toBe('2027-01-10T21:00:00.000Z');
    expect(evening.ambiguity?.options.map(({ key }) => key)).toEqual(['pm', 'am']);
  });

  test('exactly 18 h away still asks; a minute more does not', () => {
    // At 02:00, «8» is 08:00 (6 h) or 20:00 (18 h); at 01:59, 20:00 is 18 h 01 min away.
    expect(resolve('الساعة 8', '2027-01-10T02:00:00+02:00').ambiguity).not.toBeNull();
    expect(resolve('الساعة 8', '2027-01-10T01:59:00+02:00').ambiguity).toBeNull();
  });

  test('a qualifier wins over the window: «8 الصبح» at 10:00 is tomorrow morning', () => {
    const morning = resolve('الساعة 8 الصبح', '2027-01-10T10:00:00+02:00');
    expect(at(morning)).toBe('2027-01-11T06:00:00.000Z');
    expect(morning.ambiguity).toBeNull();
    expect(at(resolve('8 بالليل', '2027-01-10T06:00:00+02:00'))).toBe('2027-01-10T18:00:00.000Z');
    expect(at(resolve('الساعة 12 بالليل', '2027-01-10T10:00:00+02:00'))).toBe(
      '2027-01-10T22:00:00.000Z',
    );
    expect(at(resolve('الساعة 12', '2027-01-10T10:00:00+02:00'))).toBe('2027-01-10T10:00:00.000Z');
  });

  test('`part_of_day` qualifies a time when the words do not', () => {
    const resolution = resolve('الساعة 8', '2027-01-10T06:00:00+02:00', {
      part_of_day: 'evening',
    });
    expect(at(resolution)).toBe('2027-01-10T18:00:00.000Z');
    expect(resolution.ambiguity).toBeNull();
  });

  test('`bare_hour_policy: ask` always asks for 7–11, never for 1–6', () => {
    const ask = { time_prefs: { bare_hour_policy: 'ask' } };
    const far = resolve('الساعة 8', '2027-01-10T10:00:00+02:00', {}, ask);
    expect(at(far)).toBe('2027-01-10T18:00:00.000Z');
    expect(far.confidence).toBe(0.6);
    expect(far.ambiguity?.options).toHaveLength(2);
    expect(resolve('الساعة 5', '2027-01-10T10:00:00+02:00', {}, ask).ambiguity).toBeNull();
    expect(resolve('8 الصبح', '2027-01-10T10:00:00+02:00', {}, ask).ambiguity).toBeNull();
  });

  test('the model’s `time` is the fallback when the words hold no time', () => {
    const hint = (hour: number, minute: number, clock: '12h_spoken' | '24h') => ({
      time: { hour, minute, clock },
    });
    const now = '2027-01-10T10:00:00+02:00';
    expect(at(resolve('الخميس 5', now, hint(5, 0, '12h_spoken')))).toBe('2027-01-10T15:00:00.000Z');
    expect(at(resolve('على تسعة', now, hint(9, 0, '24h')))).toBe('2027-01-11T07:00:00.000Z');
    expect(at(resolve('على الضهر', now, hint(0, 15, '12h_spoken')))).toBe(
      '2027-01-10T22:15:00.000Z',
    );
    // The words win over a hint that disagrees.
    expect(at(resolve('اتنين ونص', now, hint(2, 0, '12h_spoken')))).toBe(
      '2027-01-10T12:30:00.000Z',
    );
  });

  test('spring forward: 00:30 does not exist on the night of the change, so it moves and says so', () => {
    // Egypt's summer time starts at 00:00 on the last Friday of April 2026 (24 April).
    const resolution = resolve('الساعة 00:30', '2026-04-23T22:00:00+02:00');
    expect(resolution.dst_shift).toBe('skipped');
    expect(at(resolution)).toBe('2026-04-23T22:00:00.000Z');
  });

  test('the zone of the context decides the wall clock', () => {
    expect(at(resolve('الساعة 5', '2027-01-10T10:00:00+04:00', {}, { zone: 'Asia/Dubai' }))).toBe(
      '2027-01-10T13:00:00.000Z',
    );
  });

  test('a time with a relation or an offset is left to the later rules; a date goes to R19, a recurrence to R15', () => {
    const ctx = context('2027-01-10T10:00:00+02:00');
    const refused = (fields: Partial<WhenSpec>) =>
      resolveEgyptianExpression(spec('الساعة 5', fields), ctx);
    for (const fields of [
      { relation: 'before' },
      {
        offset: { minutes: -30, hours: 0, days: 0, weeks: 0, months: 0 },
        time: { hour: 5, minute: 0, clock: '12h_spoken' },
      },
    ] satisfies Partial<WhenSpec>[]) {
      expect(refused(fields)).toEqual({
        ok: false,
        reason: 'not_implemented',
        feature: 'time_with_qualifiers',
      });
    }
    const absolute = spec('15/3 الساعة 5', {
      anchor: 'date',
      date: { day: 15, month: 3, year: null, calendar: 'gregorian' },
    });
    // R19 decides the day, then R03 the hour on it (f2_4_rows.json R19-date-with-time).
    expect(resolveEgyptianExpression(absolute, ctx)).toMatchObject({
      ok: true,
      resolution: { rule: 'R19', value: { kind: 'instant', at: '2027-03-15T15:00:00.000Z' } },
    });
    // «كل يوم الساعة 5»: the bare hour of R03 inside R15, 17:00 every day.
    const daily = resolveEgyptianExpression(
      spec('الساعة 5', {
        recurrence: { freq: 'daily', interval: 1, byday: [], bymonthday: null, month_part: null },
      }),
      ctx,
    );
    expect(daily).toMatchObject({
      ok: true,
      resolution: {
        rule: 'R15',
        value: {
          kind: 'recurrence',
          rrule: 'FREQ=DAILY',
          time: { kind: 'clock', hour: 17, minute: 0 },
        },
      },
    });
  });
});

describe('spokenTimeOf', () => {
  test('a 24-hour hint and an hour 0 are the 24-hour clock; a qualifier from the words is kept', () => {
    const of = (raw: string, fields: Partial<WhenSpec>): SpokenTime | null =>
      spokenTimeOf(spec(raw, fields));
    expect(of('x', { time: { hour: 9, minute: 0, clock: '24h' } })?.clock).toBe('24h');
    expect(of('x', { time: { hour: 0, minute: 5, clock: '12h_spoken' } })?.clock).toBe('24h');
    expect(of('8 الصبح', { part_of_day: 'evening' })?.qualifier).toBe('morning');
    expect(of('x', {})).toBeNull();
  });
});
