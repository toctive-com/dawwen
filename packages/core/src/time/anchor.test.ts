// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, test, vi } from 'vitest';
import { readSettings } from '../settings/groups.js';
import {
  type AnchorSpec,
  anchorForPart,
  anchorFromColumns,
  anchorSpecSchema,
  anchorToColumns,
  anchorToInstant,
  assertAnchorSpec,
  DEFAULT_BEFORE_PRAYER_MIN,
  defaultAnchor,
  MAX_ANCHOR_OFFSET_MIN,
  nextAnchorInstant,
  type PrayerTimesOf,
} from './anchor.js';
import type { PrayerTimes } from './context.js';
import { prayerTimes, prayerTimesAt } from './prayer.js';
import { partOfDaySchema } from './when-spec.js';
import { fromLocal, isoDate, type LocalDate, toLocal } from './zone.js';

const CAIRO_ZONE = 'Africa/Cairo';
const cairo = prayerTimesAt();
const date = (iso: string): LocalDate => {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return { year, month, day };
};
const wall = (instant: Date) => {
  const { year, month, day, hour, minute } = toLocal(instant, CAIRO_ZONE);
  return `${isoDate({ year, month, day })} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};
const offsetOf = (instant: Date) =>
  new Intl.DateTimeFormat('en-US', { timeZone: CAIRO_ZONE, timeZoneName: 'shortOffset' })
    .formatToParts(instant)
    .find((part) => part.type === 'timeZoneName')?.value;
const spec = (
  prayer: AnchorSpec['prayer'],
  relation: AnchorSpec['relation'],
  offset_min: number,
): AnchorSpec => ({ prayer, relation, offset_min });

/** Every prayer of every day at a fixed Cairo wall time (winter, +02:00), so the table rows read as clock times. */
const FIXED: Record<keyof PrayerTimes, string> = {
  fajr: '05:00',
  sunrise: '06:30',
  dhuhr: '12:00',
  asr: '15:00',
  maghrib: '17:30',
  isha: '19:00',
};
const fixedTimes: PrayerTimesOf = (day) => {
  const at = (time: string) => {
    const [hour, minute] = time.split(':').map(Number) as [number, number];
    return fromLocal({ ...day, hour, minute }, CAIRO_ZONE).instant;
  };
  return {
    fajr: at(FIXED.fajr),
    sunrise: at(FIXED.sunrise),
    dhuhr: at(FIXED.dhuhr),
    asr: at(FIXED.asr),
    maghrib: at(FIXED.maghrib),
    isha: at(FIXED.isha),
  };
};

describe('anchorToInstant', () => {
  const day = date('2027-01-13');
  test.each([
    ['at the adhan', spec('dhuhr', 'after', 0), '2027-01-13 12:00'],
    ['«بعد العصر» with the 15-min buffer (AC 3)', spec('asr', 'after', 15), '2027-01-13 15:15'],
    ['«قبل المغرب» 30 min before', spec('maghrib', 'before', 30), '2027-01-13 17:00'],
    ['«بعد الفجر بساعة»', spec('fajr', 'after', 60), '2027-01-13 06:00'],
    ['«قبل الفجر» across midnight', spec('fajr', 'before', 360), '2027-01-12 23:00'],
    ['«بعد العشا» across midnight', spec('isha', 'after', 300), '2027-01-14 00:00'],
    ['the largest offset after', spec('isha', 'after', MAX_ANCHOR_OFFSET_MIN), '2027-01-14 07:00'],
    [
      'the largest offset before',
      spec('fajr', 'before', MAX_ANCHOR_OFFSET_MIN),
      '2027-01-12 17:00',
    ],
  ])('%s', (_name, anchor, expected) => {
    expect(wall(anchorToInstant(day, anchor, fixedTimes))).toBe(expected);
  });

  test('follows the real Cairo times of the day it is given', () => {
    const { asr } = prayerTimes(date('2026-07-29'));
    const instant = anchorToInstant(date('2026-07-29'), spec('asr', 'after', 15), cairo);
    expect(instant.getTime() - asr.getTime()).toBe(15 * 60_000);
    // SPIKE-09 prints Asr at 16:38 that day.
    expect(wall(instant)).toMatch(/^2026-07-29 16:5[2-4]$/);
  });

  test('reads only the day it is asked about', () => {
    const asked: string[] = [];
    anchorToInstant(date('2027-03-01'), spec('isha', 'after', 10), (day) => {
      asked.push(isoDate(day));
      return fixedTimes(day);
    });
    expect(asked).toEqual(['2027-03-01']);
  });

  test.each([
    ['a negative offset', spec('asr', 'before', -5)],
    ['a fractional offset', spec('asr', 'after', 7.5)],
    ['an offset over 12 hours', spec('asr', 'after', MAX_ANCHOR_OFFSET_MIN + 1)],
    ['sunrise, which is not a prayer', { prayer: 'sunrise', relation: 'after', offset_min: 0 }],
    ['an unknown relation', { prayer: 'asr', relation: 'around', offset_min: 0 }],
    ['an extra field', { prayer: 'asr', relation: 'after', offset_min: 0, zone: 'UTC' }],
  ])('refuses %s', (_name, anchor) => {
    expect(() => anchorToInstant(date('2027-01-13'), anchor as AnchorSpec, fixedTimes)).toThrow(
      RangeError,
    );
  });
});

describe('Cairo summer time (F5.6 edge case: DST days)', () => {
  // 2026: clocks go from 00:00 to 01:00 on Friday 24 April, and from 24:00 back to 23:00 on Thursday 29 October.
  test('spring: an anchor whose wall-clock arithmetic would land in the skipped hour is the elapsed instant', () => {
    const day = date('2026-04-24');
    const { fajr } = prayerTimes(day);
    expect(wall(fajr)).toMatch(/^2026-04-24 04:4[5-7]$/);
    const instant = anchorToInstant(day, spec('fajr', 'before', 300), cairo);
    // Fajr (04:46, +03) − 5 h of elapsed time is 22:46 the day before (+02), not 23:46: the hour 00:00–01:00 never
    // happened.
    expect(instant.getTime()).toBe(fajr.getTime() - 300 * 60_000);
    expect(wall(instant)).toBe(wall(new Date(fajr.getTime() - 300 * 60_000)));
    expect(wall(instant).slice(0, 10)).toBe('2026-04-23');
    expect(offsetOf(instant)).toBe('GMT+2');
    expect(toLocal(instant, CAIRO_ZONE).hour).toBe(22);
  });

  test('spring: «بعد العشا» the night before crosses the gap by elapsed minutes', () => {
    const day = date('2026-04-23');
    const { isha } = prayerTimes(day);
    const instant = anchorToInstant(day, spec('isha', 'after', 300), cairo);
    expect(instant.getTime() - isha.getTime()).toBe(300 * 60_000);
    // Isha ≈ 19:50 (+02) + 5 h is 01:50 (+03) on the 24th, not 00:50: the clocks skipped 00:00–01:00.
    expect(offsetOf(instant)).toBe('GMT+3');
    expect(wall(instant)).toMatch(/^2026-04-24 01:/);
  });

  test('autumn: two anchors an hour apart can show the same repeated wall time', () => {
    const day = date('2026-10-29');
    const { isha } = prayerTimes(day);
    const toFirst = Math.round(
      (fromLocal({ ...day, hour: 23, minute: 30 }, CAIRO_ZONE).instant.getTime() - isha.getTime()) /
        60_000,
    );
    const first = anchorToInstant(day, spec('isha', 'after', toFirst), cairo);
    const second = anchorToInstant(day, spec('isha', 'after', toFirst + 60), cairo);
    expect(wall(first)).toBe('2026-10-29 23:30');
    expect(wall(second)).toBe('2026-10-29 23:30');
    expect(offsetOf(first)).toBe('GMT+3');
    expect(offsetOf(second)).toBe('GMT+2');
    expect(second.getTime() - first.getTime()).toBe(60 * 60_000);
  });

  test('autumn: the prayers of the day after the change are in winter time', () => {
    const instant = anchorToInstant(date('2026-10-30'), spec('dhuhr', 'after', 0), cairo);
    expect(offsetOf(instant)).toBe('GMT+2');
    expect(wall(instant)).toMatch(/^2026-10-30 11:/);
  });
});

describe('nextAnchorInstant (F5.6 edge case: «بعد الضهر» after Asr is tomorrow’s)', () => {
  const at = (local: string) => {
    const [day = '', time = ''] = local.split(' ');
    const [hour, minute] = time.split(':').map(Number) as [number, number];
    return fromLocal({ ...date(day), hour, minute }, CAIRO_ZONE).instant;
  };
  test.each([
    ['before it today', '2027-01-13 09:00', spec('dhuhr', 'after', 15), '2027-01-13 12:15'],
    ['at that very minute', '2027-01-13 12:15', spec('dhuhr', 'after', 15), '2027-01-13 12:15'],
    ['said after Asr', '2027-01-13 15:30', spec('dhuhr', 'after', 15), '2027-01-14 12:15'],
    [
      '«قبل الفجر» said in the evening',
      '2027-01-13 21:00',
      spec('fajr', 'before', 30),
      '2027-01-14 04:30',
    ],
    [
      '«قبل الفجر» said after midnight',
      '2027-01-14 01:00',
      spec('fajr', 'before', 30),
      '2027-01-14 04:30',
    ],
    [
      'a late «بعد العشا» still to come after midnight',
      '2027-01-14 01:00',
      spec('isha', 'after', 360),
      '2027-01-14 01:00',
    ],
    [
      'a late «بعد العشا» passed after midnight',
      '2027-01-14 01:01',
      spec('isha', 'after', 360),
      '2027-01-15 01:00',
    ],
    [
      'an early «قبل الفجر» two days ahead',
      '2027-01-13 23:00',
      spec('fajr', 'before', MAX_ANCHOR_OFFSET_MIN),
      '2027-01-14 17:00',
    ],
  ])('%s', (_name, now, anchor, expected) => {
    const next = nextAnchorInstant(at(now), anchor, CAIRO_ZONE, fixedTimes);
    expect(wall(next.instant)).toBe(expected);
    // The prayer of `date` is the one the anchor hangs on.
    expect(next.instant.getTime()).toBe(anchorToInstant(next.date, anchor, fixedTimes).getTime());
  });

  test('with the Fajr rollover (D-037), «بعد العشا» at 01:00 is tonight’s, the user-day after the running one', () => {
    // At 01:00 on the 14th the running user-day is the 13th; its Isha has passed, so the next is the 14th's.
    const next = nextAnchorInstant(
      at('2027-01-14 01:00'),
      spec('isha', 'after', 15),
      CAIRO_ZONE,
      cairo,
    );
    expect(next.date).toEqual(date('2027-01-14'));
    expect(next.instant.getTime()).toBe(
      prayerTimes(date('2027-01-14')).isha.getTime() + 15 * 60_000,
    );
  });

  test('takes the day of `now` in the zone it is given, not in UTC', () => {
    // 23:30 in Cairo is 21:30 UTC; in Tokyo it is already the next morning.
    const now = at('2027-01-13 23:30');
    const anchor = spec('fajr', 'after', 0);
    expect(nextAnchorInstant(now, anchor, CAIRO_ZONE, fixedTimes).date).toEqual(date('2027-01-14'));
    const asked: string[] = [];
    nextAnchorInstant(now, anchor, 'Asia/Tokyo', (day) => {
      asked.push(isoDate(day));
      return fixedTimes(day);
    });
    // The search starts a day before the zone's today: the 13th in Tokyo, the 12th in Cairo.
    expect(asked[0]).toBe('2027-01-13');
  });

  test('across the spring change, the next Fajr is the real one', () => {
    const next = nextAnchorInstant(
      at('2026-04-23 23:30'),
      spec('fajr', 'after', 0),
      CAIRO_ZONE,
      cairo,
    );
    expect(next.date).toEqual(date('2026-04-24'));
    expect(next.instant).toEqual(prayerTimes(date('2026-04-24')).fajr);
  });

  test('refuses an invalid now and prayer times that never move forward', () => {
    expect(() =>
      nextAnchorInstant(new Date(Number.NaN), spec('asr', 'after', 0), CAIRO_ZONE, fixedTimes),
    ).toThrow('Invalid now');
    const frozen = fixedTimes(date('2020-01-01'));
    expect(() =>
      nextAnchorInstant(at('2027-01-13 09:00'), spec('asr', 'after', 0), CAIRO_ZONE, () => frozen),
    ).toThrow(/No asr anchor/);
  });
});

describe('purity', () => {
  afterEach(() => vi.useRealTimers());

  test('never reads the clock: the same inputs give the same answer whatever the time is', () => {
    const now = new Date('2027-01-13T10:00:00Z');
    const anchor = spec('maghrib', 'before', 30);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2001-01-01T00:00:00Z'));
    const first = nextAnchorInstant(now, anchor, CAIRO_ZONE, cairo);
    const firstDay = anchorToInstant(date('2027-06-01'), anchor, cairo);
    vi.setSystemTime(new Date('2099-12-31T23:59:00Z'));
    expect(nextAnchorInstant(now, anchor, CAIRO_ZONE, cairo)).toEqual(first);
    expect(anchorToInstant(date('2027-06-01'), anchor, cairo)).toEqual(firstDay);
  });

  test('does not change the spec or the prayer times it is given', () => {
    const anchor = Object.freeze(spec('asr', 'after', 15));
    const times = fixedTimes(date('2027-01-13'));
    const asr = times.asr.getTime();
    anchorToInstant(date('2027-01-13'), anchor, () => times);
    expect(times.asr.getTime()).toBe(asr);
    expect(anchor).toEqual(spec('asr', 'after', 15));
  });
});

describe('default anchors (F5.6 Behavior 3)', () => {
  test('«بعد X» is X + the buffer, 15 min unless the user changed it', () => {
    expect(defaultAnchor('asr', 'after')).toEqual(spec('asr', 'after', 15));
    const buffers = readSettings('religious_prefs', {
      prayer_buffer_min: { maghrib: 25 },
    }).prayer_buffer_min;
    expect(defaultAnchor('maghrib', 'after', buffers)).toEqual(spec('maghrib', 'after', 25));
    expect(defaultAnchor('isha', 'after', buffers)).toEqual(spec('isha', 'after', 15));
    expect(defaultAnchor('fajr', 'after', { fajr: 0 })).toEqual(spec('fajr', 'after', 0));
  });

  test('«قبل X» is X − 30 min, whatever the buffer', () => {
    expect(defaultAnchor('maghrib', 'before', { maghrib: 25 })).toEqual(
      spec('maghrib', 'before', DEFAULT_BEFORE_PRAYER_MIN),
    );
  });

  test('AC 3: «بعد العصر» today fires at Asr + 15 min', () => {
    const day = date('2026-10-23');
    const instant = anchorToInstant(day, defaultAnchor('asr', 'after'), cairo);
    expect(instant.getTime() - prayerTimes(day).asr.getTime()).toBe(15 * 60_000);
  });

  test.each([
    ['fajr', spec('fajr', 'after', 0)],
    ['dhuhr', spec('dhuhr', 'after', 0)],
    ['asr', spec('asr', 'after', 0)],
    ['maghrib', spec('maghrib', 'after', 0)],
    ['isha', spec('isha', 'after', 0)],
    ['after_fajr', spec('fajr', 'after', 15)],
    ['after_dhuhr', spec('dhuhr', 'after', 15)],
    ['after_asr', spec('asr', 'after', 15)],
    ['after_maghrib', spec('maghrib', 'after', 15)],
    ['after_isha', spec('isha', 'after', 15)],
    ['before_fajr', spec('fajr', 'before', 30)],
    ['before_dhuhr', spec('dhuhr', 'before', 30)],
    ['before_asr', spec('asr', 'before', 30)],
    ['before_maghrib', spec('maghrib', 'before', 30)],
    ['before_isha', spec('isha', 'before', 30)],
  ] as const)('the F2.4 part %s', (part, expected) => {
    expect(anchorForPart(part)).toEqual(expected);
  });

  test('a part uses the user’s buffer for its prayer', () => {
    expect(anchorForPart('after_dhuhr', { dhuhr: 20 })).toEqual(spec('dhuhr', 'after', 20));
  });

  test('parts that are not one of the five prayers have no anchor', () => {
    const anchored = partOfDaySchema.options.filter((part) => anchorForPart(part) !== null);
    expect(anchored).toHaveLength(15);
    for (const part of [
      'morning',
      'night',
      'midnight',
      'work_end',
      'jumuah',
      'after_jumuah',
      'suhoor',
      'iftar',
      'after_taraweeh',
    ] as const) {
      expect(anchorForPart(part)).toBeNull();
    }
  });
});

describe('stored columns', () => {
  test.each([
    ['asr', 15, spec('asr', 'after', 15)],
    ['maghrib', -30, spec('maghrib', 'before', 30)],
    ['fajr', 0, spec('fajr', 'after', 0)],
  ] as const)('%s %i ↔ spec', (prayer, offset, expected) => {
    expect(anchorFromColumns(prayer, offset)).toEqual(expected);
    expect(anchorToColumns(expected)).toEqual({ anchor: prayer, offset_min: offset });
  });

  test('refuses columns no spec can hold', () => {
    expect(() => anchorFromColumns('asr', MAX_ANCHOR_OFFSET_MIN + 1)).toThrow(RangeError);
    expect(() => anchorFromColumns('asr', -(MAX_ANCHOR_OFFSET_MIN + 1))).toThrow(RangeError);
    expect(() => anchorToColumns(spec('asr', 'after', 1.5))).toThrow(RangeError);
  });

  test('the schema and the assertion agree', () => {
    expect(anchorSpecSchema.safeParse(spec('isha', 'before', 30)).success).toBe(true);
    expect(assertAnchorSpec(spec('isha', 'before', 30))).toEqual(spec('isha', 'before', 30));
  });
});
