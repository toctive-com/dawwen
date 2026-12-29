// SPDX-License-Identifier: AGPL-3.0-only
// What `core/time` asks of the engine's `Intl`. Node runs it here; the on-device parity run (06-quality §2, T2.4-08)
// runs the same file inside Hermes, where `apps/mobile` loads FormatJS whenever the `@dawwen/i18n` probe fails.
import { expect, test } from 'vitest';
import { addDays, fromLocal, isoDate, type LocalDate } from './zone.js';

test('the engine writes midnight as 00 with h23 and Latin digits under any default locale', () => {
  const format = new Intl.DateTimeFormat('ar-EG-u-ca-gregory-nu-latn', {
    timeZone: 'Africa/Cairo',
    hourCycle: 'h23',
    hour: 'numeric',
    minute: 'numeric',
  });
  const hour = format
    .formatToParts(new Date('2027-01-09T22:00:00Z'))
    .find(({ type }) => type === 'hour');
  expect(hour?.value).toMatch(/^0?0$/);
});

/** The first day of a Hijri month by the engine's Umm al-Qura calendar, searched from `from`. */
function firstDayOf(hijriMonth: number, hijriYear: number, from: LocalDate): string | null {
  const format = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  });
  for (let index = 0; index < 400; index += 1) {
    const date = addDays(from, index);
    const noon = fromLocal({ ...date, hour: 12, minute: 0 }, 'UTC').instant;
    const parts = Object.fromEntries(
      format.formatToParts(noon).map(({ type, value }) => [type, value]),
    );
    if (
      parts.day === '1' &&
      Number(parts.month) === hijriMonth &&
      Number.parseInt(parts.year ?? '', 10) === hijriYear
    ) {
      return isoDate(date);
    }
  }
  return null;
}

test('Node computes the Umm al-Qura dates that SPIKE-09 found, the source of the `core/calendar` table', () => {
  const RAMADAN = 9;
  const SHAWWAL = 10;
  expect(firstDayOf(RAMADAN, 1448, { year: 2027, month: 1, day: 1 })).toBe('2027-02-08');
  expect(firstDayOf(SHAWWAL, 1448, { year: 2027, month: 1, day: 1 })).toBe('2027-03-09');
  expect(firstDayOf(RAMADAN, 1449, { year: 2027, month: 12, day: 1 })).toBe('2028-01-28');
});
