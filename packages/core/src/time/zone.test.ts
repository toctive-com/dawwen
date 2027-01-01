// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  addDays,
  addMonths,
  compareDates,
  dayBounds,
  daysBetween,
  daysInMonth,
  fromLocal,
  isoDate,
  isZone,
  type LocalDate,
  type LocalDateTime,
  localDateOf,
  offsetMinutes,
  parseIsoDate,
  toLocal,
  weekdayOf,
} from './zone.js';

const CAIRO = 'Africa/Cairo';
const at = (iso: string) => new Date(iso);
const local = (text: string): LocalDateTime => {
  const [date = '', time = '00:00'] = text.split(' ');
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  return { year, month, day, hour, minute };
};
const FRIDAY = 5;
const THURSDAY = 4;
const SATURDAY = 6;

/** The last given weekday of a month. */
function lastWeekday(year: number, month: number, weekday: number): LocalDate {
  let date: LocalDate = { year, month, day: daysInMonth(year, month) };
  while (weekdayOf(date) !== weekday) date = addDays(date, -1);
  return date;
}

/** Every instant in the year at which the offset of `zone` changes, to the minute. */
function transitions(year: number, zone: string): { at: Date; from: number; to: number }[] {
  const found: { at: Date; from: number; to: number }[] = [];
  const hour = 3_600_000;
  const end = Date.UTC(year + 1, 0, 1);
  let previous = offsetMinutes(new Date(Date.UTC(year, 0, 1)), zone);
  for (let time = Date.UTC(year, 0, 1) + hour; time <= end; time += hour) {
    const offset = offsetMinutes(new Date(time), zone);
    if (offset !== previous) {
      let low = time - hour;
      let high = time;
      while (high - low > 60_000) {
        const middle = low + Math.floor((high - low) / 120_000) * 60_000;
        if (offsetMinutes(new Date(middle), zone) === offset) high = middle;
        else low = middle;
      }
      found.push({ at: new Date(high), from: previous, to: offset });
      previous = offset;
    }
  }
  return found;
}

describe('Egypt summer time from the zone data (F2.4 Behavior 5)', () => {
  test('Cairo is UTC+2 in winter and UTC+3 in summer', () => {
    expect(offsetMinutes(at('2027-01-10T08:00:00Z'), CAIRO)).toBe(120);
    expect(offsetMinutes(at('2026-07-29T08:00:00Z'), CAIRO)).toBe(180);
    expect(offsetMinutes(at('2027-07-29T08:00:00Z'), CAIRO)).toBe(180);
  });

  test.each([2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030])(
    'in %i the clocks go forward at the start of the last Friday of April and back at the end of the last Thursday of October',
    (year) => {
      const [spring, autumn, ...rest] = transitions(year, CAIRO);
      expect(rest).toEqual([]);
      expect(spring).toMatchObject({ from: 120, to: 180 });
      expect(autumn).toMatchObject({ from: 180, to: 120 });
      // 00:00 becomes 01:00 on the Friday.
      expect(toLocal(spring!.at, CAIRO)).toEqual({
        ...lastWeekday(year, 4, FRIDAY),
        hour: 1,
        minute: 0,
      });
      // 24:00 on the Thursday becomes 23:00 of the same Thursday.
      expect(toLocal(autumn!.at, CAIRO)).toEqual({
        ...lastWeekday(year, 10, THURSDAY),
        hour: 23,
        minute: 0,
      });
    },
  );

  test('a time in the spring gap moves to the first valid minute', () => {
    // 2026-04-24 is the last Friday of April: 00:00–00:59 does not exist.
    for (const time of ['00:00', '00:30', '00:59']) {
      expect(fromLocal(local(`2026-04-24 ${time}`), CAIRO)).toEqual({
        instant: at('2026-04-23T22:00:00Z'),
        shift: 'skipped',
      });
    }
    expect(fromLocal(local('2026-04-23 23:59'), CAIRO)).toEqual({
      instant: at('2026-04-23T21:59:00Z'),
      shift: 'exact',
    });
    expect(fromLocal(local('2026-04-24 01:00'), CAIRO)).toEqual({
      instant: at('2026-04-23T22:00:00Z'),
      shift: 'exact',
    });
  });

  test('a time that happens twice in autumn takes the first one', () => {
    // 2026-10-29 is the last Thursday of October: 23:00–23:59 happens twice.
    expect(fromLocal(local('2026-10-29 23:30'), CAIRO)).toEqual({
      instant: at('2026-10-29T20:30:00Z'),
      shift: 'repeated',
    });
    expect(fromLocal(local('2026-10-29 22:59'), CAIRO)).toEqual({
      instant: at('2026-10-29T19:59:00Z'),
      shift: 'exact',
    });
    expect(fromLocal(local('2026-10-30 00:00'), CAIRO)).toEqual({
      instant: at('2026-10-29T22:00:00Z'),
      shift: 'exact',
    });
  });

  test('zones with other rules: no summer time, half hours and a half-hour change', () => {
    expect(fromLocal(local('2026-07-01 12:00'), 'Asia/Riyadh').instant).toEqual(
      at('2026-07-01T09:00:00Z'),
    );
    expect(fromLocal(local('2026-07-01 12:00'), 'Asia/Kolkata').instant).toEqual(
      at('2026-07-01T06:30:00Z'),
    );
    // Lord Howe moves by 30 minutes: 02:00 becomes 02:30 on 2026-10-04.
    expect(fromLocal(local('2026-10-04 02:10'), 'Australia/Lord_Howe')).toEqual({
      instant: at('2026-10-03T15:30:00Z'),
      shift: 'skipped',
    });
    expect(fromLocal(local('2026-03-08 02:30'), 'America/New_York')).toEqual({
      instant: at('2026-03-08T07:00:00Z'),
      shift: 'skipped',
    });
  });

  // ~50,000 ICU conversions: about a second here, several on a loaded runner, so the timeout is explicit and generous.
  test(
    '[F2.4-AC7] 10,000 random instants across the Egyptian clock changes come back to the same wall time',
    {
      timeout: 60_000,
    },
    () => {
      // A fixed generator, so a failure can be replayed.
      let seed = 20_261_229;
      const random = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
      };
      const start = Date.UTC(2023, 3, 1);
      const end = Date.UTC(2031, 0, 1);
      const transitionTimes = [2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030].flatMap((year) =>
        transitions(year, CAIRO).map(({ at: moment }) => moment.getTime()),
      );
      const misses: unknown[] = [];
      for (let index = 0; index < 10_000; index += 1) {
        // Half of them within a day of a clock change, where the mistakes are.
        const near = transitionTimes[Math.floor(random() * transitionTimes.length)] ?? start;
        const time =
          index % 2 === 0
            ? near + Math.floor((random() - 0.5) * 2 * 86_400_000)
            : start + Math.floor(random() * (end - start));
        const instant = new Date(Math.floor(time / 60_000) * 60_000);
        const wall = toLocal(instant, CAIRO);
        const back = fromLocal(wall, CAIRO);
        const again = toLocal(back.instant, CAIRO);
        const roundTrips =
          JSON.stringify(again) === JSON.stringify(wall) &&
          (back.shift === 'exact'
            ? back.instant.getTime() === instant.getTime()
            : back.shift === 'repeated');
        // One assertion at the end: two `expect`s per instant were a quarter of the time, and the list names every miss.
        if (!roundTrips) misses.push({ instant: instant.toISOString(), wall, back, again });
      }
      expect(misses).toEqual([]);
    },
  );

  test('every local minute either exists or moves forward to the end of the gap', () => {
    let minute = local('2027-04-29 22:00');
    for (let step = 0; step < 6 * 60; step += 1) {
      const { instant, shift } = fromLocal(minute, CAIRO);
      if (shift === 'skipped') {
        expect(toLocal(instant, CAIRO)).toEqual(local('2027-04-30 01:00'));
      } else expect(toLocal(instant, CAIRO)).toEqual(minute);
      const next = new Date(
        Date.UTC(minute.year, minute.month - 1, minute.day, minute.hour, minute.minute + 1),
      );
      minute = toLocal(next, 'UTC');
    }
  });
});

describe('civil dates', () => {
  test('weekdays count from Sunday, as `time_prefs` does', () => {
    expect(weekdayOf({ year: 2027, month: 1, day: 9 })).toBe(SATURDAY);
    expect(weekdayOf({ year: 2027, month: 1, day: 10 })).toBe(0);
    expect(weekdayOf({ year: 2027, month: 1, day: 8 })).toBe(FRIDAY);
  });

  test('days and months roll over month, year and leap-day edges', () => {
    expect(addDays({ year: 2026, month: 12, day: 31 }, 1)).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
    expect(addDays({ year: 2028, month: 2, day: 28 }, 1)).toEqual({
      year: 2028,
      month: 2,
      day: 29,
    });
    expect(addDays({ year: 2027, month: 3, day: 1 }, -1)).toEqual({
      year: 2027,
      month: 2,
      day: 28,
    });
    expect(addMonths({ year: 2027, month: 1, day: 31 }, 1)).toEqual({
      year: 2027,
      month: 2,
      day: 28,
    });
    expect(addMonths({ year: 2028, month: 1, day: 31 }, 1)).toEqual({
      year: 2028,
      month: 2,
      day: 29,
    });
    expect(addMonths({ year: 2027, month: 1, day: 15 }, -1)).toEqual({
      year: 2026,
      month: 12,
      day: 15,
    });
    expect(addMonths({ year: 2027, month: 11, day: 30 }, 14)).toEqual({
      year: 2029,
      month: 1,
      day: 30,
    });
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
  });

  test('comparing and counting days', () => {
    const a = { year: 2027, month: 1, day: 9 };
    const b = { year: 2027, month: 2, day: 8 };
    expect(daysBetween(a, b)).toBe(30);
    expect(daysBetween(b, a)).toBe(-30);
    expect(compareDates(a, b)).toBe(-1);
    expect(compareDates(b, a)).toBe(1);
    expect(compareDates(a, { ...a })).toBe(0);
  });

  test('dates are stored as YYYY-MM-DD and only real dates are read back', () => {
    expect(isoDate({ year: 2027, month: 2, day: 8 })).toBe('2027-02-08');
    expect(isoDate({ year: 999, month: 1, day: 1 })).toBe('0999-01-01');
    expect(parseIsoDate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
    expect(parseIsoDate('2027-02-29')).toBeNull();
    expect(parseIsoDate('2027-13-01')).toBeNull();
    expect(parseIsoDate('2027-1-01')).toBeNull();
  });

  test('the local day of an instant depends on the zone', () => {
    // 23:30 UTC on Friday is already Saturday in Cairo.
    expect(localDateOf(at('2027-01-08T23:30:00Z'), CAIRO)).toEqual({
      year: 2027,
      month: 1,
      day: 9,
    });
    expect(localDateOf(at('2027-01-08T23:30:00Z'), 'UTC')).toEqual({
      year: 2027,
      month: 1,
      day: 8,
    });
    expect(toLocal(at('2027-01-08T22:00:00Z'), CAIRO)).toEqual(local('2027-01-09 00:00'));
  });

  test('unknown zones are refused', () => {
    expect(isZone(CAIRO)).toBe(true);
    expect(isZone('Mars/Olympus_Mons')).toBe(false);
  });
});

describe('the instants of a Cairo day (F0.8 cost rollups)', () => {
  const day = (text: string) => parseIsoDate(text)!;
  const hours = ({ start, end }: { start: Date; end: Date }) =>
    (end.getTime() - start.getTime()) / 3_600_000;

  test('a winter day runs from 22:00 UTC the evening before, 24 hours', () => {
    const bounds = dayBounds(day('2026-12-31'), CAIRO);
    expect(bounds).toEqual({ start: at('2026-12-30T22:00:00Z'), end: at('2026-12-31T22:00:00Z') });
    expect(hours(bounds)).toBe(24);
  });

  test('a summer day runs from 21:00 UTC the evening before, 24 hours', () => {
    expect(dayBounds(day('2026-07-29'), CAIRO)).toEqual({
      start: at('2026-07-28T21:00:00Z'),
      end: at('2026-07-29T21:00:00Z'),
    });
  });

  test('the spring day has 23 hours and starts at 01:00, as 00:00 does not exist', () => {
    const bounds = dayBounds(day('2026-04-24'), CAIRO);
    expect(bounds).toEqual({ start: at('2026-04-23T22:00:00Z'), end: at('2026-04-24T21:00:00Z') });
    expect(hours(bounds)).toBe(23);
    expect(toLocal(bounds.start, CAIRO)).toEqual(local('2026-04-24 01:00'));
    // The day before ends where it starts: no instant falls between two days.
    expect(dayBounds(day('2026-04-23'), CAIRO).end).toEqual(bounds.start);
  });

  test('the autumn day has 25 hours, its 23:00 twice', () => {
    const bounds = dayBounds(day('2026-10-29'), CAIRO);
    expect(bounds).toEqual({ start: at('2026-10-28T21:00:00Z'), end: at('2026-10-29T22:00:00Z') });
    expect(hours(bounds)).toBe(25);
    expect(dayBounds(day('2026-10-30'), CAIRO).start).toEqual(bounds.end);
  });

  test('every instant of a day maps back to that day, and the end to the next', () => {
    for (const text of ['2026-04-24', '2026-10-29', '2026-12-31', '2027-01-01']) {
      const { start, end } = dayBounds(day(text), CAIRO);
      expect(isoDate(localDateOf(start, CAIRO))).toBe(text);
      expect(isoDate(localDateOf(new Date(end.getTime() - 1), CAIRO))).toBe(text);
      expect(isoDate(localDateOf(end, CAIRO))).toBe(isoDate(addDays(day(text), 1)));
    }
  });

  test('midnight in Cairo belongs to the new day, one millisecond before to the old one', () => {
    expect(isoDate(localDateOf(at('2026-12-31T22:00:00Z'), CAIRO))).toBe('2027-01-01');
    expect(isoDate(localDateOf(at('2026-12-31T21:59:59.999Z'), CAIRO))).toBe('2026-12-31');
    // UTC still says the old day for two hours.
    expect(at('2026-12-31T23:30:00Z').toISOString().slice(0, 10)).toBe('2026-12-31');
    expect(isoDate(localDateOf(at('2026-12-31T23:30:00Z'), CAIRO))).toBe('2027-01-01');
  });
});
