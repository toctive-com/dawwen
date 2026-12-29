// SPDX-License-Identifier: AGPL-3.0-only
import { CalculationMethod, Coordinates, PrayerTimes as AdhanPrayerTimes } from 'adhan';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CAIRO,
  clearPrayerCache,
  DEFAULT_IMSAK_OFFSET_MIN,
  DEFAULT_SUHOOR_OFFSET_MIN,
  iftarTime,
  imsakTime,
  PRAYER_NAMES,
  type PrayerDate,
  type PrayerLocation,
  type PrayerName,
  prayerTimes,
  prayerTimesAt,
  suhoorTime,
} from './prayer.js';

const ALEXANDRIA: PrayerLocation = { latitude: 31.2001, longitude: 29.9187 };
const ASWAN: PrayerLocation = { latitude: 24.0889, longitude: 32.8998 };
const CITIES = { Cairo: CAIRO, Alexandria: ALEXANDRIA, Aswan: ASWAN } as const;

// The times printed in Egyptian newspapers that SPIKE-09 quotes (docs/spikes/SPIKE-09.md), Cairo wall clock.
type Row = readonly [string, string, string, string, string, string];
const PRINTED: Record<string, Record<keyof typeof CITIES, Row>> = {
  '2026-01-11': {
    Cairo: ['05:20', '06:52', '12:03', '14:55', '17:14', '18:36'],
    Alexandria: ['05:27', '07:00', '12:08', '14:57', '17:17', '18:40'],
    Aswan: ['05:06', '06:33', '11:56', '14:59', '17:20', '18:37'],
  },
  // The first day of summer time.
  '2026-04-24': {
    Cairo: ['04:46', '06:19', '12:53', '16:30', '19:28', '20:51'],
    Alexandria: ['04:48', '06:23', '12:59', '16:37', '19:35', '20:59'],
    Aswan: ['04:53', '06:19', '12:47', '16:15', '19:14', '20:31'],
  },
  '2026-07-29': {
    Cairo: ['04:33', '06:12', '13:01', '16:38', '19:51', '21:18'],
    Alexandria: ['04:34', '06:15', '13:07', '16:46', '19:58', '21:27'],
    Aswan: ['04:45', '06:16', '12:55', '16:19', '19:33', '20:54'],
  },
  '2026-10-23': {
    Cairo: ['05:35', '07:02', '12:39', '15:51', '18:16', '19:34'],
    Alexandria: ['05:40', '07:09', '12:44', '15:55', '18:20', '19:39'],
    Aswan: ['05:27', '06:49', '12:33', '15:49', '18:16', '19:29'],
  },
};

// Zones on both sides of the date line and of Greenwich, and Cairo itself, whose clocks move at midnight.
const PROCESS_ZONES = [
  'UTC',
  'Africa/Cairo',
  'America/Los_Angeles',
  'Pacific/Pago_Pago',
  'Pacific/Kiritimati',
  'Asia/Tokyo',
  'America/Sao_Paulo',
];

const day = (text: string): PrayerDate => {
  const [year, month, date] = text.split('-').map(Number) as [number, number, number];
  return { year, month, day: date };
};

const cairoClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const wallClock = (instant: Date) => cairoClock.format(instant);
const minutesOf = (clock: string) => {
  const [hours, minutes] = clock.split(':').map(Number) as [number, number];
  return hours * 60 + minutes;
};
const cairoOffsetMin = (instant: Date) => {
  const part = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    timeZoneName: 'shortOffset',
  })
    .formatToParts(instant)
    .find(({ type }) => type === 'timeZoneName')?.value;
  return Number(part?.replace('GMT', '') ?? Number.NaN) * 60;
};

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

describe('prayerTimes against the times printed in Egypt (SPIKE-09)', () => {
  const cases = Object.entries(PRINTED).flatMap(([date, cities]) =>
    Object.entries(cities).map(([city, row]) => ({ date, city: city as keyof typeof CITIES, row })),
  );

  it('really runs in another process zone when TZ changes', () => {
    expect(inZone('America/Los_Angeles', () => new Date(2026, 0, 1).getTimezoneOffset())).toBe(480);
    expect(inZone('Pacific/Kiritimati', () => new Date(2026, 0, 1).getTimezoneOffset())).toBe(-840);
  });

  it.each(PROCESS_ZONES)('[F5.6-AC1] every time is within ±1 min in a process in %s', (zone) => {
    inZone(zone, () => {
      for (const { date, city, row } of cases) {
        const times = prayerTimes(day(date), CITIES[city]);
        PRAYER_NAMES.forEach((name, index) => {
          const difference = minutesOf(wallClock(times[name])) - minutesOf(row[index] as string);
          expect(Math.abs(difference), `${date} ${city} ${name}`).toBeLessThanOrEqual(1);
        });
      }
    });
  });

  it('[F5.6-AC2] gives the same instants in every process zone', () => {
    const reference = inZone('UTC', () =>
      cases.map(({ date, city }) =>
        PRAYER_NAMES.map((name) => prayerTimes(day(date), CITIES[city])[name].getTime()),
      ),
    );
    for (const zone of PROCESS_ZONES) {
      const result = inZone(zone, () =>
        cases.map(({ date, city }) =>
          PRAYER_NAMES.map((name) => prayerTimes(day(date), CITIES[city])[name].getTime()),
        ),
      );
      expect(result, zone).toEqual(reference);
    }
  });

  it("removes the minute that adhan's Egyptian method adds to Dhuhr, and changes nothing else", () => {
    for (const { date, city } of cases) {
      const place = CITIES[city];
      const stock = new AdhanPrayerTimes(
        new Coordinates(place.latitude, place.longitude),
        new Date(`${date}T12:00:00`),
        CalculationMethod.Egyptian(),
      );
      const ours = prayerTimes(day(date), place);
      expect(stock.dhuhr.getTime() - ours.dhuhr.getTime(), `${date} ${city}`).toBe(60_000);
      for (const name of ['fajr', 'sunrise', 'asr', 'maghrib', 'isha'] as const) {
        expect(ours[name].getTime(), `${date} ${city} ${name}`).toBe(stock[name].getTime());
      }
    }
  });

  it('uses the Shafi Asr (shadow length 1), not the Hanafi one', () => {
    // A Hanafi Asr would be about an hour later than the printed 16:38.
    expect(
      Math.abs(minutesOf(wallClock(prayerTimes(day('2026-07-29')).asr)) - minutesOf('16:38')),
    ).toBeLessThanOrEqual(1);
  });

  it('rounds every time to the whole minute', () => {
    for (const name of PRAYER_NAMES) {
      expect(prayerTimes(day('2026-07-29'))[name].getTime() % 60_000).toBe(0);
    }
  });
});

describe('prayerTimes over a year', () => {
  const everyDay = (year: number) =>
    Array.from({ length: 366 }, (_, index) => new Date(Date.UTC(year, 0, 1 + index)))
      .filter((date) => date.getUTCFullYear() === year)
      .map((date) => ({ year, month: date.getUTCMonth() + 1, day: date.getUTCDate() }));

  it.each(Object.entries(CITIES))(
    'keeps Fajr < Sunrise < Dhuhr < Asr < Maghrib < Isha every day of 2027 in %s',
    (_, place) => {
      for (const date of everyDay(2027)) {
        const times = prayerTimes(date, place);
        const instants = PRAYER_NAMES.map((name) => times[name].getTime());
        expect(instants, JSON.stringify(date)).toEqual([...instants].sort((a, b) => a - b));
      }
    },
  );

  it('puts every time on its own day in Cairo, and Dhuhr near solar noon', () => {
    for (const date of everyDay(2028)) {
      const times = prayerTimes(date);
      const dayOf = (instant: Date) =>
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(instant);
      const iso = `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
      for (const name of PRAYER_NAMES) expect(dayOf(times[name]), `${iso} ${name}`).toBe(iso);
      // Mean solar noon at 31.2357° E is 09:55 UTC; the equation of time moves it by at most 17 min.
      const dhuhrUtc = times.dhuhr.getUTCHours() * 60 + times.dhuhr.getUTCMinutes();
      expect(Math.abs(dhuhrUtc - (9 * 60 + 55)), iso).toBeLessThanOrEqual(17);
    }
  });

  it('moves smoothly from day to day (at most 2 min, except across summer time)', () => {
    const dates = everyDay(2027);
    for (let index = 1; index < dates.length; index += 1) {
      const before = prayerTimes(dates[index - 1] as PrayerDate);
      const after = prayerTimes(dates[index] as PrayerDate);
      for (const name of PRAYER_NAMES) {
        const shift = (after[name].getTime() - before[name].getTime()) / 60_000 - 24 * 60;
        expect(Math.abs(shift), `${JSON.stringify(dates[index])} ${name}`).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe('prayerTimes on the days the clocks change in Egypt', () => {
  // Summer time 2026 runs from Friday 24 April 00:00 to Thursday 29 October 24:00 (tzdata).
  const transitions = [
    { before: '2026-04-23', after: '2026-04-24', hour: 1 },
    { before: '2026-10-29', after: '2026-10-30', hour: -1 },
    { before: '2027-04-29', after: '2027-04-30', hour: 1 },
  ];

  it.each(transitions)(
    'keeps the instants continuous from $before to $after',
    ({ before, after, hour }) => {
      for (const zone of ['Africa/Cairo', 'UTC', 'America/Los_Angeles']) {
        inZone(zone, () => {
          const first = prayerTimes(day(before));
          const second = prayerTimes(day(after));
          expect(cairoOffsetMin(second.dhuhr) - cairoOffsetMin(first.dhuhr)).toBe(hour * 60);
          for (const name of PRAYER_NAMES) {
            // The instants move by about a day; only the wall clock jumps by the hour.
            const instantShift =
              (second[name].getTime() - first[name].getTime()) / 60_000 - 24 * 60;
            expect(Math.abs(instantShift), `${zone} ${name}`).toBeLessThanOrEqual(2);
            const clockShift =
              minutesOf(wallClock(second[name])) - minutesOf(wallClock(first[name]));
            expect(Math.abs(clockShift - hour * 60), `${zone} ${name}`).toBeLessThanOrEqual(2);
          }
        });
      }
    },
  );

  it('computes the day itself in a process in Cairo, where midnight does not exist on 24 April 2026', () => {
    const cairo = inZone('Africa/Cairo', () => wallClock(prayerTimes(day('2026-04-24')).fajr));
    const utc = inZone('UTC', () => wallClock(prayerTimes(day('2026-04-24')).fajr));
    expect(cairo).toBe(utc);
    expect(Math.abs(minutesOf(cairo) - minutesOf('04:46'))).toBeLessThanOrEqual(1);
  });
});

describe('Ramadan helpers', () => {
  // Ramadan 1447 began in Egypt on 19 February 2026; Ramadan 1449 is expected on 28 January 2028 (SPIKE-09, D-040).
  const ramadanDays = [
    '2026-02-19',
    '2026-03-05',
    '2026-03-19',
    '2027-02-08',
    '2028-01-28',
    '2028-02-25',
  ];

  it.each(ramadanDays)('puts iftar at Maghrib and imsak and suhoor before Fajr on %s', (date) => {
    const times = prayerTimes(day(date));
    expect(iftarTime(day(date))).toEqual(times.maghrib);
    expect(times.fajr.getTime() - imsakTime(day(date)).getTime()).toBe(
      DEFAULT_IMSAK_OFFSET_MIN * 60_000,
    );
    expect(times.fajr.getTime() - suhoorTime(day(date)).getTime()).toBe(
      DEFAULT_SUHOOR_OFFSET_MIN * 60_000,
    );
    // The fast lasts between 12 and 15 hours in Egyptian winters and springs.
    const fastHours = (iftarTime(day(date)).getTime() - imsakTime(day(date)).getTime()) / 3_600_000;
    expect(fastHours).toBeGreaterThan(12);
    expect(fastHours).toBeLessThan(15);
  });

  it('pins the first day of Ramadan 1449 in Cairo (regression of the computed values)', () => {
    const date = day('2028-01-28');
    expect(wallClock(suhoorTime(date))).toBe('04:18');
    expect(wallClock(imsakTime(date))).toBe('04:58');
    expect(wallClock(prayerTimes(date).fajr)).toBe('05:18');
    expect(wallClock(iftarTime(date))).toBe('17:28');
  });

  it('takes the offsets of the Ramadan profile and the place', () => {
    const date = day('2028-01-28');
    const fajr = prayerTimes(date, ASWAN).fajr.getTime();
    expect(suhoorTime(date, ASWAN, 90).getTime()).toBe(fajr - 90 * 60_000);
    expect(imsakTime(date, ASWAN, 0).getTime()).toBe(fajr);
    expect(iftarTime(date, ALEXANDRIA)).toEqual(prayerTimes(date, ALEXANDRIA).maghrib);
  });

  it.each([-1, 1.5, 241, Number.NaN])('refuses an offset of %s minutes', (offset) => {
    expect(() => suhoorTime(day('2028-01-28'), CAIRO, offset)).toThrow(RangeError);
    expect(() => imsakTime(day('2028-01-28'), CAIRO, offset)).toThrow(RangeError);
  });
});

describe('prayerTimes inputs and cache', () => {
  it('defaults to Cairo and the Egyptian method', () => {
    expect(prayerTimes(day('2026-07-29'))).toEqual(
      prayerTimes(day('2026-07-29'), CAIRO, 'egyptian'),
    );
    expect(CAIRO).toEqual({ latitude: 30.0444, longitude: 31.2357 });
  });

  it('gives the shape of the resolver context with prayerTimesAt', () => {
    const atAswan = prayerTimesAt(ASWAN);
    expect(atAswan(day('2026-07-29'))).toEqual(prayerTimes(day('2026-07-29'), ASWAN));
    expect(Object.keys(atAswan(day('2026-07-29')))).toEqual([...PRAYER_NAMES]);
  });

  it('serves a cached day without letting the caller change it', () => {
    const first = prayerTimes(day('2026-07-29'));
    expect(Object.isFrozen(first)).toBe(true);
    first.fajr.setTime(0);
    const second = prayerTimes(day('2026-07-29'));
    expect(second.fajr.getTime()).not.toBe(0);
    expect(wallClock(second.fajr)).toBe(wallClock(prayerTimes(day('2026-07-29')).fajr));
  });

  it('keeps places apart in the cache', () => {
    const cairo = prayerTimes(day('2026-07-29'), CAIRO);
    const aswan = prayerTimes(day('2026-07-29'), ASWAN);
    expect(aswan.fajr.getTime()).not.toBe(cairo.fajr.getTime());
  });

  it('stays correct after many more days than the cache holds', () => {
    const reference = prayerTimes(day('2026-01-11')).isha.getTime();
    for (let index = 0; index < 1500; index += 1) {
      prayerTimes({
        year: 2030 + Math.floor(index / 365),
        month: 1 + (index % 12),
        day: 1 + (index % 28),
      });
    }
    expect(prayerTimes(day('2026-01-11')).isha.getTime()).toBe(reference);
  });

  it('computes outside Egypt and at high latitudes', () => {
    const london = prayerTimes(day('2026-06-21'), { latitude: 51.5074, longitude: -0.1278 });
    const tromso = prayerTimes(day('2026-06-21'), { latitude: 69.6492, longitude: 18.9553 });
    for (const times of [london, tromso]) {
      for (const name of PRAYER_NAMES)
        expect(Number.isFinite(times[name].getTime()), name).toBe(true);
    }
  });

  it.each<[string, PrayerDate]>([
    ['30 February', { year: 2026, month: 2, day: 30 }],
    ['29 February of a common year', { year: 2027, month: 2, day: 29 }],
    ['month 13', { year: 2026, month: 13, day: 1 }],
    ['day 0', { year: 2026, month: 1, day: 0 }],
    ['a fractional day', { year: 2026, month: 1, day: 1.5 }],
    ['year 99', { year: 99, month: 1, day: 1 }],
  ])('refuses %s', (_, date) => {
    expect(() => prayerTimes(date)).toThrow(RangeError);
  });

  it('accepts 29 February of a leap year', () => {
    expect(() => prayerTimes({ year: 2028, month: 2, day: 29 })).not.toThrow();
  });

  it.each<[string, PrayerLocation]>([
    ['a latitude over 90', { latitude: 91, longitude: 31 }],
    ['a longitude over 180', { latitude: 30, longitude: 181 }],
    ['NaN', { latitude: Number.NaN, longitude: 31 }],
  ])('refuses %s', (_, location) => {
    expect(() => prayerTimes(day('2026-07-29'), location)).toThrow(RangeError);
    expect(() => prayerTimesAt(location)).toThrow(RangeError);
  });

  it('returns the names in their order', () => {
    const order: PrayerName[] = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
    expect([...PRAYER_NAMES]).toEqual(order);
  });
});
