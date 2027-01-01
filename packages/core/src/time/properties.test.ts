// SPDX-License-Identifier: AGPL-3.0-only
// Property tests of the F2.4 resolver (T2.4-08): Egypt's clock changes (F2.4 AC7, Behavior 5), month ends (R11) and
// the Umm al-Qura table against the engine's own `islamic-umalqura` calendar (R16, SPIKE-09). The clock changes are
// found by scanning the engine's zone data here, not taken from `zone.ts`, so the resolver is checked against an
// independent reading of the same IANA rules.
import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  gregorianOf,
  HIJRI_TABLE_YEARS,
  hijriMonthLength,
  hijriOf,
  umAlQura,
} from '../calendar/hijri.js';
import { calendarProvider } from '../calendar/provider.js';
import { resolveContext } from './context.js';
import { resolveEgyptianExpression } from './resolve.js';
import { spec, tablePrayers } from './table/harness.js';
import {
  addDays,
  daysInMonth,
  isoDate,
  type LocalDate,
  type LocalDateTime,
  localDateOf,
} from './zone.js';

// One seed per run, in every test's name, so a failure in CI reruns locally with `FC_SEED=<seed>`.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } })
  .process.env;
const SEED = Number(env['FC_SEED'] ?? Date.now() % 2 ** 31);
fc.configureGlobal({ seed: SEED });
// Thousands of runs each; the default 5 s is short when the whole suite shares the machine.
const PROPERTY_TIMEOUT = { timeout: 60_000 };

const ZONE = 'Africa/Cairo';
const HOUR = 3_600_000;
const MINUTE = 60_000;

/** The wall clock of `instant` in Cairo, read straight from the engine. */
const wallFormat = new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});
function wall(instant: Date): LocalDateTime {
  const parts = Object.fromEntries(
    wallFormat.formatToParts(instant).map(({ type, value }) => [type, Number(value)]),
  );
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 0,
    day: parts.day ?? 0,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
  };
}
const offsetOf = (instant: Date) => {
  const local = wall(instant);
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  return Math.round((asUtc - Math.floor(instant.getTime() / MINUTE) * MINUTE) / MINUTE);
};

/** Every change of Cairo's offset from 2023 (summer time reinstated) to 2030, scanned hour by hour. */
function transitions(): { at: Date; from: number; to: number }[] {
  const found: { at: Date; from: number; to: number }[] = [];
  let previous = offsetOf(new Date(Date.UTC(2023, 0, 1)));
  for (let t = Date.UTC(2023, 0, 1); t < Date.UTC(2031, 0, 1); t += HOUR) {
    const offset = offsetOf(new Date(t));
    if (offset !== previous) found.push({ at: new Date(t), from: previous, to: offset });
    previous = offset;
  }
  return found;
}
const TRANSITIONS = transitions();

const sameWall = (a: LocalDateTime, b: LocalDateTime) =>
  a.year === b.year &&
  a.month === b.month &&
  a.day === b.day &&
  a.hour === b.hour &&
  a.minute === b.minute;

const context = (now: Date) =>
  resolveContext({
    now,
    zone: ZONE,
    prayer_times: tablePrayers(ZONE),
    hijri: umAlQura,
    calendar: calendarProvider(),
  });

function resolvedInstant(input: Parameters<typeof spec>[0], now: Date) {
  const result = resolveEgyptianExpression(spec(input), context(now));
  if (!result.ok || result.resolution.value.kind !== 'instant') {
    throw new Error(`not an instant: ${JSON.stringify(result)}`);
  }
  return { at: new Date(result.resolution.value.at), shift: result.resolution.dst_shift };
}

/** A wall-clock minute within three days of a Cairo clock change. */
const nearTransition = fc.record({
  transition: fc.constantFrom(...TRANSITIONS),
  days: fc.integer({ min: -3, max: 3 }),
  minuteOfDay: fc.integer({ min: 0, max: 1439 }),
});

describe(`Egypt’s clock changes (F2.4 Behavior 5) (seed ${SEED})`, PROPERTY_TIMEOUT, () => {
  test('the zone data has Egypt’s summer time: two changes a year from 2023', () => {
    expect(TRANSITIONS).toHaveLength(16);
    expect(TRANSITIONS.filter(({ to }) => to === 180)).toHaveLength(8);
  });

  test('[F2.4-AC7] 10,000 wall times around the changes round-trip through the resolver', async () => {
    await fc.assert(
      fc.property(nearTransition, ({ transition, days, minuteOfDay }) => {
        const day = addDays(localDateOf(transition.at, ZONE), days);
        const intended: LocalDateTime = {
          ...day,
          hour: Math.floor(minuteOfDay / 60),
          minute: minuteOfDay % 60,
        };
        // Said at noon the day before: «بكرة الساعة HH:MM» on a 24-hour clock has one reading.
        const now = new Date(Date.UTC(day.year, day.month - 1, day.day - 1, 10, 0));
        const { at, shift } = resolvedInstant(
          {
            raw: 'بكرة',
            anchor: 'tomorrow',
            time: { hour: intended.hour, minute: intended.minute, clock: '24h' },
          },
          now,
        );
        const got = wall(at);
        if (shift === 'skipped') {
          // Spring forward: the time does not exist; it moves to the first valid minute, the change itself.
          expect(TRANSITIONS.some((t) => t.at.getTime() === at.getTime() && t.to > t.from)).toBe(
            true,
          );
          expect(isoDate(got)).toBe(isoDate(intended));
          expect(got.hour * 60 + got.minute).toBeGreaterThan(minuteOfDay);
        } else {
          expect(sameWall(got, intended)).toBe(true);
          // Fall back: the repeated hour takes its first occurrence; an hour earlier the clock did not show it yet.
          const earlier = wall(new Date(at.getTime() - HOUR));
          const later = wall(new Date(at.getTime() + HOUR));
          expect(sameWall(earlier, intended)).toBe(false);
          expect(shift === 'repeated').toBe(sameWall(later, intended));
        }
      }),
      { numRuns: 10_000 },
    );
  });

  test('R04 «كمان N ساعة» is N elapsed hours, whatever the wall clock does', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...TRANSITIONS),
        fc.integer({ min: -36 * 60, max: 36 * 60 }),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 59 }),
        (transition, minutesFrom, hours, minutes) => {
          const now = new Date(transition.at.getTime() + minutesFrom * MINUTE);
          const { at } = resolvedInstant(
            {
              raw: 'كمان',
              anchor: 'now',
              offset: { minutes, hours, days: 0, weeks: 0, months: 0 },
            },
            now,
          );
          expect(at.getTime() - now.getTime()).toBe((hours * 60 + minutes) * MINUTE);
        },
      ),
      { numRuns: 2_000 },
    );
  });

  test('R04 «بعد N يوم» keeps the wall-clock time across a change, unless the day skips it', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...TRANSITIONS),
        fc.integer({ min: -48, max: 0 }),
        fc.integer({ min: 1, max: 3 }),
        (transition, hoursBefore, days) => {
          const now = new Date(transition.at.getTime() + hoursBefore * HOUR + 7 * MINUTE);
          const { at, shift } = resolvedInstant(
            {
              raw: 'بعد',
              anchor: 'now',
              offset: { minutes: 0, hours: 0, days, weeks: 0, months: 0 },
            },
            now,
          );
          const before = wall(now);
          const after = wall(at);
          expect(isoDate(after)).toBe(isoDate(addDays(before, days)));
          if (shift !== 'skipped') {
            expect([after.hour, after.minute]).toEqual([before.hour, before.minute]);
          }
        },
      ),
      { numRuns: 2_000 },
    );
  });
});

/** A Gregorian day inside the Hijri table, 1440–1480 AH. */
const tableDay = fc
  .integer({ min: 0, max: 14_000 })
  .map((days): LocalDate => addDays({ year: 2018, month: 9, day: 11 }, days));

describe(`month ends (R11) (seed ${SEED})`, PROPERTY_TIMEOUT, () => {
  test('«آخر الشهر» is the last day of the month, never before today', async () => {
    await fc.assert(
      fc.property(tableDay, (today) => {
        const now = new Date(Date.UTC(today.year, today.month - 1, today.day, 8, 0));
        const result = resolveEgyptianExpression(
          spec({ raw: 'آخر الشهر', anchor: 'month', qualifier: 'plain', month_part: 'end' }),
          context(now),
        );
        if (!result.ok || result.resolution.value.kind !== 'date') throw new Error('not a date');
        const end = result.resolution.value.date;
        const last = { ...today, day: daysInMonth(today.year, today.month) };
        expect(end).toBe(isoDate(last));
        expect(addDays(last, 1).day).toBe(1);
      }),
      { numRuns: 2_000 },
    );
  });
});

describe(`the Umm al-Qura table (R16, SPIKE-09) (seed ${SEED})`, PROPERTY_TIMEOUT, () => {
  const engine = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  });
  const engineHijri = (date: LocalDate) => {
    const parts = Object.fromEntries(
      engine
        .formatToParts(new Date(Date.UTC(date.year, date.month - 1, date.day, 12)))
        .map(({ type, value }) => [type, Number.parseInt(value, 10)]),
    );
    return { year: parts.year, month: parts.month, day: parts.day };
  };

  test('a Gregorian day round-trips through its Hijri date', async () => {
    await fc.assert(
      fc.property(tableDay, (day) => {
        const hijri = hijriOf(day);
        if (hijri === null) return; // past the last month of the table
        expect(gregorianOf(hijri)).toEqual(day);
      }),
      { numRuns: 5_000 },
    );
  });

  test('the table gives the Hijri date of the engine’s islamic-umalqura calendar', async () => {
    await fc.assert(
      fc.property(tableDay, (day) => {
        const hijri = hijriOf(day);
        if (hijri === null) return;
        expect(hijri).toEqual(engineHijri(day));
      }),
      { numRuns: 5_000 },
    );
  });

  test('a Hijri date round-trips through its Gregorian day, and the next day follows it', async () => {
    const hijriDate = fc
      .record({
        year: fc.integer({ min: HIJRI_TABLE_YEARS.first, max: HIJRI_TABLE_YEARS.last }),
        month: fc.integer({ min: 1, max: 12 }),
        day: fc.integer({ min: 1, max: 30 }),
      })
      .filter(({ year, month, day }) => day <= (hijriMonthLength(year, month) ?? 0));
    await fc.assert(
      fc.property(hijriDate, (hijri) => {
        const day = gregorianOf(hijri) as LocalDate;
        expect(day).not.toBeNull();
        expect(hijriOf(day)).toEqual(hijri);
        const next = hijriOf(addDays(day, 1));
        if (next === null) return;
        const length = hijriMonthLength(hijri.year, hijri.month) as number;
        if (hijri.day < length) expect(next).toEqual({ ...hijri, day: hijri.day + 1 });
        else expect(next.day).toBe(1);
      }),
      { numRuns: 5_000 },
    );
  });

  test('every month of the table has 29 or 30 days', () => {
    for (let year = HIJRI_TABLE_YEARS.first; year <= HIJRI_TABLE_YEARS.last; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        expect([29, 30]).toContain(hijriMonthLength(year, month));
      }
    }
  });

  test('«أول يوم رمضان» resolves to 1 Ramadan of the table from any day of the year before it', async () => {
    await fc.assert(
      fc.property(tableDay, (today) => {
        const now = new Date(Date.UTC(today.year, today.month - 1, today.day, 8, 0));
        const result = resolveEgyptianExpression(
          spec({ raw: 'أول يوم رمضان', anchor: 'hijri_event', hijri_event: 'ramadan_start' }),
          context(now),
        );
        if (!result.ok) return; // beyond the calendar
        if (result.resolution.value.kind !== 'date') throw new Error('not a date');
        const first = result.resolution.value.date;
        const hijri = hijriOf({
          year: Number(first.slice(0, 4)),
          month: Number(first.slice(5, 7)),
          day: Number(first.slice(8, 10)),
        });
        expect(hijri).toMatchObject({ month: 9, day: 1 });
        expect(first >= isoDate(today)).toBe(true);
        // The next one: no 1 Ramadan lies between today and it.
        const today_hijri = hijriOf(today);
        if (today_hijri) {
          const thisYear = gregorianOf({ year: today_hijri.year, month: 9, day: 1 });
          if (thisYear && isoDate(thisYear) >= isoDate(today))
            expect(first).toBe(isoDate(thisYear));
        }
      }),
      { numRuns: 1_000 },
    );
  });
});
