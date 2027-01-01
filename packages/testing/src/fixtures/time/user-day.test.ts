// SPDX-License-Identifier: AGPL-3.0-only
// The user-day table checked against itself and against the platform's zone data (T5.3-14). The F2.4 helper runs
// the table in `packages/core/src/time/user-day-fixture.test.ts`.
import { describe, expect, test } from 'vitest';
import {
  DAY_ROLLOVERS,
  USER_DAY_CASES,
  USER_DAY_ROWS,
  USER_DAY_TAGS,
  type UserDayRow,
} from './user-day.js';

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The wall clock of `instant` in `zone`: `YYYY-MM-DDTHH:MM` and the offset as `+HH:MM`. */
function wall(instant: Date, zone: string): { date: string; time: string; offset: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  const offset = (parts.timeZoneName as string).replace('GMT', '') || '+00:00';
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    offset,
  };
}

const previousDay = (date: string): string => {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
};

/** The D-037 rule written out once more, independently of `core/time`. */
function expectedUserDay(row: UserDayRow, rollover: 'fajr' | 'midnight'): string {
  if (rollover === 'midnight') return row.calendar;
  const beforeNoon = Number(wall(new Date(row.instant), row.zone).time.slice(0, 2)) < 12;
  const beforeFajr = new Date(row.instant).getTime() < new Date(row.fajr).getTime();
  return beforeNoon && beforeFajr ? previousDay(row.calendar) : row.calendar;
}

describe('user-day fixture', () => {
  test('row names are unique and every tag has a row', () => {
    const names = USER_DAY_ROWS.map((row) => row.name);
    expect(new Set(names).size).toBe(names.length);
    const tags = new Set(USER_DAY_ROWS.flatMap((row) => row.tags));
    expect([...tags].sort()).toEqual([...USER_DAY_TAGS].sort());
  });

  test('both day_rollover values are expanded for every row', () => {
    expect(USER_DAY_CASES).toHaveLength(USER_DAY_ROWS.length * DAY_ROLLOVERS.length);
    expect(new Set(USER_DAY_CASES.map((c) => c.name)).size).toBe(USER_DAY_CASES.length);
  });

  describe.each(USER_DAY_ROWS)('$name', (row) => {
    test('instants and dates are well formed', () => {
      expect(row.instant).toMatch(ISO_INSTANT);
      expect(row.fajr).toMatch(ISO_INSTANT);
      expect(row.calendar).toMatch(ISO_DATE);
      expect(row.user_day.fajr).toMatch(ISO_DATE);
      expect(row.user_day.midnight).toMatch(ISO_DATE);
      if (row.hijri !== undefined) expect(row.hijri).toMatch(ISO_DATE);
    });

    test('the written offset and calendar date are the zone’s at that instant', () => {
      const at = wall(new Date(row.instant), row.zone);
      expect(at.offset).toBe(row.instant.slice(-6));
      expect(at.time).toBe(row.instant.slice(11, 16));
      expect(at.date).toBe(row.calendar);
    });

    test('Fajr is on the calendar date, before noon, with the zone’s offset', () => {
      const at = wall(new Date(row.fajr), row.zone);
      expect(at.date).toBe(row.calendar);
      expect(at.offset).toBe(row.fajr.slice(-6));
      expect(Number(at.time.slice(0, 2))).toBeLessThan(12);
    });

    test('the expected user-days follow D-037', () => {
      expect(row.user_day.midnight).toBe(expectedUserDay(row, 'midnight'));
      expect(row.user_day.fajr).toBe(expectedUserDay(row, 'fajr'));
    });

    if (row.hijri !== undefined) {
      test('the Hijri date is Umm al-Qura’s', () => {
        const parts = Object.fromEntries(
          new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
            timeZone: 'UTC',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
          })
            .formatToParts(new Date(`${row.calendar}T12:00:00Z`))
            .map((part) => [part.type, Number.parseInt(part.value, 10)]),
        );
        const pad = (n: number | undefined) => String(n).padStart(2, '0');
        expect(`${parts.year}-${pad(parts.month)}-${pad(parts.day)}`).toBe(row.hijri);
      });
    }
  });

  test.each(USER_DAY_CASES)(
    '$name: the rollover is Fajr exactly when the day has not rolled over',
    (c) => {
      expect(c.user_day).toBe(c.row.user_day[c.day_rollover]);
      if (c.day_rollover === 'midnight') expect(c.rollover).toBeNull();
      expect(c.rollover).toBe(c.user_day === c.row.calendar ? null : c.row.fajr);
    },
  );

  test('the spring-forward gap: 01:00 (UTC+3) is one minute after 23:59 (UTC+2)', () => {
    const before = USER_DAY_ROWS.find((r) => r.name.startsWith('Thursday 23:59 before the spring'));
    const after = USER_DAY_ROWS.find((r) => r.name.startsWith('Friday 01:00'));
    expect(new Date(after!.instant).getTime() - new Date(before!.instant).getTime()).toBe(60_000);
  });

  test('the fall-back night: the two 23:30s are an hour apart', () => {
    const [first, second] = USER_DAY_ROWS.filter((r) => r.name.startsWith('Thursday 23:30'));
    expect(new Date(second!.instant).getTime() - new Date(first!.instant).getTime()).toBe(
      3_600_000,
    );
  });
});
