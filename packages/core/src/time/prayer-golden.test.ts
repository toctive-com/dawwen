// SPDX-License-Identifier: AGPL-3.0-only
// T5.6-08: `core/time/prayer.ts` against the golden timetable of `@dawwen/testing/prayer` (an implementation
// independent of `adhan`, and the times printed in Egypt), the ordering property, the days the clocks change, and the
// anchors on top. The same checks run in the browser engines (apps/mobile/parity) for F5.6 AC 2.
import {
  compareWithGolden,
  GOLDEN_CITIES,
  GOLDEN_DAYS,
  GOLDEN_TOLERANCE_MIN,
  type GoldenDay,
  goldenInstant,
  orderingViolations,
  parityVector,
  parseDate,
  seededRandom,
} from '@dawwen/testing/prayer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Prayer } from '../enums.js';
import {
  type AnchorSpec,
  anchorToInstant,
  defaultAnchor,
  MAX_ANCHOR_OFFSET_MIN,
} from './anchor.js';
import {
  clearPrayerCache,
  PRAYER_NAMES,
  type PrayerDate,
  type PrayerLocation,
  prayerTimes,
  prayerTimesAt,
} from './prayer.js';

const MINUTE = 60_000;
const PRAYERS: readonly Prayer[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

// Zones on both sides of the date line and of Greenwich, and Cairo itself, whose clocks move at midnight.
const PROCESS_ZONES = [
  'UTC',
  'Africa/Cairo',
  'America/Los_Angeles',
  'Pacific/Pago_Pago',
  'Pacific/Kiritimati',
];

// `core` is typed without Node; the tests still run in Node, whose zone follows `TZ` when it changes.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } })
  .process.env;
const originalZone = env.TZ;
function inZone<T>(zone: string, run: () => T): T {
  env.TZ = zone;
  clearPrayerCache();
  try {
    return run();
  } finally {
    env.TZ = originalZone;
    clearPrayerCache();
  }
}
beforeEach(() => clearPrayerCache());
afterEach(() => {
  env.TZ = originalZone;
});

const cairoOffsetMin = (instant: Date) => {
  const name = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    timeZoneName: 'longOffset',
  })
    .formatToParts(instant)
    .find(({ type }) => type === 'timeZoneName')?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
  if (!match) return 0;
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
};

const goldenTime = (row: GoldenDay, prayer: Prayer) =>
  goldenInstant(row.date, row.times[PRAYER_NAMES.indexOf(prayer)] as string, row.utcOffset);
const tagged = (tag: GoldenDay['tags'][number]) =>
  GOLDEN_DAYS.filter(({ tags }) => tags.includes(tag));

describe('prayerTimes against the golden timetable', () => {
  it.each(PROCESS_ZONES)(
    '[F5.6-AC1] is within ±1 min of the independent reference for Cairo, Alexandria and Aswan in a process in %s',
    (zone) => {
      expect(inZone(zone, () => compareWithGolden(prayerTimes))).toEqual([]);
    },
  );

  it.each(PROCESS_ZONES)(
    '[F5.6-AC1] is within ±1 min of the times printed in Egypt (SPIKE-09) in a process in %s',
    (zone) => {
      expect(inZone(zone, () => compareWithGolden(prayerTimes, { reference: 'printed' }))).toEqual(
        [],
      );
    },
  );

  it.each([
    ['the days the clocks move forward', 'dst-start'],
    ['the days the clocks move back', 'dst-end'],
    ['the days after a change', 'dst-after'],
    ['the days before summer time', 'dst-eve'],
    ['Ramadan days', 'ramadan'],
  ] as const)('holds on %s, in a process in Cairo', (_, tag) => {
    const days = tagged(tag);
    expect(days.length).toBeGreaterThanOrEqual(6);
    expect(inZone('Africa/Cairo', () => compareWithGolden(prayerTimes, { days }))).toEqual([]);
  });

  it('fails a computation one minute further off than the tolerance (the check can fail)', () => {
    const late = (date: PrayerDate, location: PrayerLocation) => {
      const times = prayerTimes(date, location);
      return { ...times, asr: new Date(times.asr.getTime() + (GOLDEN_TOLERANCE_MIN + 1) * MINUTE) };
    };
    expect(compareWithGolden(late).length).toBeGreaterThan(0);
  });

  it('[F5.6-AC2] gives the same instants for the parity inputs in every process zone', () => {
    const reference = inZone('UTC', () => parityVector(prayerTimes));
    for (const zone of PROCESS_ZONES) {
      expect(
        inZone(zone, () => parityVector(prayerTimes)),
        zone,
      ).toEqual(reference);
    }
  });
});

describe('the ordering property', () => {
  // A seeded draw, so a failure names the same case on every run.
  const random = seededRandom(0x0fa1);
  const between = (low: number, high: number) => low + random() * (high - low);
  const randomDate = (fromYear: number, toYear: number): PrayerDate => {
    const start = Date.UTC(fromYear, 0, 1);
    const at = new Date(start + Math.floor(random() * (Date.UTC(toYear + 1, 0, 1) - start)));
    return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
  };

  it('keeps Fajr < Sunrise < Dhuhr < Asr < Maghrib < Isha on 3,000 random days and places in Egypt, 1900–2200', () => {
    for (let index = 0; index < 3_000; index += 1) {
      const date = randomDate(1900, 2200);
      const location = { latitude: between(22, 31.7), longitude: between(24.7, 36.9) };
      const violations = orderingViolations(prayerTimes(date, location));
      expect(violations, JSON.stringify({ date, location })).toEqual([]);
    }
  });

  it('keeps the order up to 55° of latitude, for the world-city list', () => {
    for (let index = 0; index < 1_000; index += 1) {
      const date = randomDate(2000, 2100);
      const location = { latitude: between(-55, 55), longitude: between(-180, 180) };
      const violations = orderingViolations(prayerTimes(date, location));
      expect(violations, JSON.stringify({ date, location })).toEqual([]);
    }
  });

  it('keeps the order on every golden day, in every process zone', () => {
    for (const zone of PROCESS_ZONES) {
      inZone(zone, () => {
        for (const row of GOLDEN_DAYS) {
          const times = prayerTimes(parseDate(row.date), GOLDEN_CITIES[row.city]);
          expect(orderingViolations(times), `${zone} ${row.date} ${row.city}`).toEqual([]);
        }
      });
    }
  });

  it('keeps anchors monotonic: a later offset is a later instant, and equal offsets follow the prayers', () => {
    for (let index = 0; index < 500; index += 1) {
      const date = randomDate(2020, 2040);
      const times = prayerTimesAt({ latitude: between(22, 31.7), longitude: between(24.7, 36.9) });
      const prayer = PRAYERS[Math.floor(random() * PRAYERS.length)] as Prayer;
      // Signed offsets from − MAX to + MAX, drawn and sorted: their instants must come out sorted too.
      const signed = Array.from(
        { length: 6 },
        () =>
          // `|| 0`: no −0, which is not the 0 of an `after` anchor.
          Math.round(between(-MAX_ANCHOR_OFFSET_MIN, MAX_ANCHOR_OFFSET_MIN)) || 0,
      ).sort((a, b) => a - b);
      const instants = signed.map((offset) =>
        anchorToInstant(
          date,
          { prayer, relation: offset < 0 ? 'before' : 'after', offset_min: Math.abs(offset) },
          times,
        ).getTime(),
      );
      const context = JSON.stringify({ date, prayer, signed });
      expect(instants, context).toEqual([...instants].sort((a, b) => a - b));
      // The offset is elapsed time from the adhan, whatever the clocks do.
      instants.forEach((instant, at) =>
        expect(instant - times(date)[prayer].getTime(), context).toBe(
          (signed[at] as number) * MINUTE,
        ),
      );
      const offset = Math.round(between(0, 60));
      const relation = random() < 0.5 ? 'after' : 'before';
      const ordered = PRAYERS.map((each) =>
        anchorToInstant(date, { prayer: each, relation, offset_min: offset }, times).getTime(),
      );
      expect(ordered, `${context} ${relation} ${offset}`).toEqual(
        [...ordered].sort((a, b) => a - b),
      );
    }
  });
});

describe('the days the clocks change in Egypt', () => {
  it('reads the golden days at the offset Cairo has on them', () => {
    for (const row of [...tagged('dst-start'), ...tagged('dst-end'), ...tagged('dst-eve')]) {
      const times = prayerTimes(parseDate(row.date), GOLDEN_CITIES[row.city]);
      for (const name of PRAYER_NAMES) {
        expect(cairoOffsetMin(times[name]) / 60, `${row.date} ${name}`).toBe(
          Number(row.utcOffset.slice(0, 3)),
        );
      }
    }
  });

  it.each([
    // Fajr of the first summer day minus 5 h lands before the skipped hour 00:00–01:00: six hours on the wall clock.
    ['2026-04-24', { prayer: 'fajr', relation: 'before', offset_min: 300 }, 6 * 60],
    ['2027-04-30', { prayer: 'fajr', relation: 'before', offset_min: 300 }, 6 * 60],
    // Isha of the last summer day plus 5 h lands after the repeated hour 23:00–24:00: four hours on the wall clock.
    ['2026-10-29', { prayer: 'isha', relation: 'after', offset_min: 300 }, 4 * 60],
    ['2027-10-28', { prayer: 'isha', relation: 'after', offset_min: 300 }, 4 * 60],
  ] satisfies [string, AnchorSpec, number][])(
    'puts an anchor across the change of %s at the elapsed offset from the adhan',
    (date, spec, wallMinutes) => {
      for (const city of Object.values(GOLDEN_CITIES)) {
        const times = prayerTimesAt(city);
        const adhan = times(parseDate(date))[spec.prayer];
        const instant = anchorToInstant(parseDate(date), spec, times);
        expect(Math.abs(instant.getTime() - adhan.getTime())).toBe(spec.offset_min * MINUTE);
        const wall = (at: Date) => at.getTime() / MINUTE + cairoOffsetMin(at);
        expect(Math.abs(wall(instant) - wall(adhan))).toBe(wallMinutes);
      }
    },
  );

  it('[F5.6-AC3] fires «بعد العصر» at Asr + the default buffer ± 1 min of the golden Asr, on every golden day', () => {
    const spec = defaultAnchor('asr', 'after');
    expect(spec.offset_min).toBe(15);
    for (const row of GOLDEN_DAYS) {
      const instant = anchorToInstant(
        parseDate(row.date),
        spec,
        prayerTimesAt(GOLDEN_CITIES[row.city]),
      );
      const expected = goldenTime(row, 'asr').getTime() + 15 * MINUTE;
      expect(Math.abs(instant.getTime() - expected), `${row.date} ${row.city}`).toBeLessThanOrEqual(
        GOLDEN_TOLERANCE_MIN * MINUTE,
      );
    }
  });
});
