// SPDX-License-Identifier: AGPL-3.0-only
// The Hijri dates that drive behaviour (SPIKE-09, 02 §7): the Umm al-Qura months of `hijri-table.ts`, never the
// device's `Intl`, so the phone, the browser and the server agree. `Intl` (`islamic-umalqura`) only displays them
// (`hijriDate` in `@dawwen/i18n`).
//
// Umm al-Qura vs Egypt. Umm al-Qura starts a month when the moon sets after the sun in Mecca on the 29th evening;
// Egypt's Dar al-Ifta also waits for a sighting, and a moon that sets only minutes after the sun cannot be seen. So
// Ramadan and the Eids start in Egypt on the computed day or one day later (three of seven checked in SPIKE-09). The
// table keeps how long the moon stays up after sunset in Cairo on the eve of Ramadan, Shawwal and Dhu al-Hijja;
// below `LOW_MOON_MINUTES` the month is marked `egypt_may_lag`, and the confirmation (T7.2-05) offers the next day
// first. Whatever the mark, the computed day is only a default: the owner's confirmed or shifted
// `calendar_overrides` row (`source='user'`) wins in `core/calendar` (provider.ts), and every resolver reads that.
import type { HijriCalendar, HijriDate } from '../time/context.js';
import { addDays, compareDates, daysBetween, type LocalDate, parseIsoDate } from '../time/zone.js';
import { HIJRI_YEARS } from './hijri-table.js';

/**
 * Minutes of moon after sunset in Cairo under which Egypt often starts the month a day later. A guess between the
 * 12 minutes seen with a one-day lag and the 35 seen without (SPIKE-09).
 */
export const LOW_MOON_MINUTES = 30;

export const RAMADAN = 9;
export const SHAWWAL = 10;
export const DHU_AL_HIJJA = 12;

interface HijriYear {
  year: number;
  start: LocalDate;
  /** Twelve month lengths. */
  lengths: readonly number[];
  /** Minutes of moon after sunset on the eve of Ramadan, Shawwal and Dhu al-Hijja. */
  moon: Readonly<Record<number, number>>;
}

const YEARS: readonly HijriYear[] = HIJRI_YEARS.map(
  ([year, start, lengths, ramadan, shawwal, dhulHijja]) => ({
    year,
    start: parseIsoDate(start) as LocalDate,
    lengths: [...lengths].map((digit) => (digit === '1' ? 30 : 29)),
    moon: { [RAMADAN]: ramadan, [SHAWWAL]: shawwal, [DHU_AL_HIJJA]: dhulHijja },
  }),
);

const FIRST = YEARS[0] as HijriYear;
const LAST = YEARS.at(-1) as HijriYear;

/** The Hijri years the table holds, inclusive. */
export const HIJRI_TABLE_YEARS = { first: FIRST.year, last: LAST.year } as const;

const yearOf = (year: number): HijriYear | undefined => YEARS[year - FIRST.year];

/** The first Gregorian day of a Hijri month; null outside the table. */
export function hijriMonthStart(year: number, month: number): LocalDate | null {
  const row = yearOf(year);
  if (!row || month < 1 || month > 12) return null;
  const before = row.lengths.slice(0, month - 1).reduce((sum, length) => sum + length, 0);
  return addDays(row.start, before);
}

/** 29 or 30; null outside the table. */
export function hijriMonthLength(year: number, month: number): number | null {
  if (month < 1 || month > 12) return null;
  return yearOf(year)?.lengths[month - 1] ?? null;
}

/**
 * True when Egypt may start this month one day after Umm al-Qura: the moon stays up less than `LOW_MOON_MINUTES`
 * after sunset in Cairo on the eve. Only Ramadan, Shawwal and Dhu al-Hijja are measured; null for the others.
 */
export function egyptMayLag(year: number, month: number): boolean | null {
  const minutes = yearOf(year)?.moon[month];
  return minutes === undefined ? null : minutes < LOW_MOON_MINUTES;
}

/** The Umm al-Qura day of a Gregorian day; null outside the table. */
export function hijriOf(date: LocalDate): HijriDate | null {
  if (compareDates(date, FIRST.start) < 0) return null;
  let index = YEARS.length - 1;
  while (index > 0 && compareDates((YEARS[index] as HijriYear).start, date) > 0) index -= 1;
  const row = YEARS[index] as HijriYear;
  let day = daysBetween(row.start, date);
  for (let month = 1; month <= 12; month += 1) {
    const length = row.lengths[month - 1] as number;
    if (day < length) return { year: row.year, month, day: day + 1 };
    day -= length;
  }
  // After the last month of the last year.
  return null;
}

/** The Gregorian day of a Hijri date; null outside the table or past the month's length. */
export function gregorianOf({ year, month, day }: HijriDate): LocalDate | null {
  const start = hijriMonthStart(year, month);
  const length = hijriMonthLength(year, month);
  if (!start || !length || day < 1 || day > length) return null;
  return addDays(start, day - 1);
}

/** The table as the resolver's `HijriCalendar` (F2.4 `ctx.hijri`). */
export const umAlQura: HijriCalendar = {
  toHijri(date) {
    const hijri = hijriOf(date);
    if (!hijri) {
      throw new RangeError(
        `Outside the Hijri table (${HIJRI_TABLE_YEARS.first}–${HIJRI_TABLE_YEARS.last} AH)`,
      );
    }
    return hijri;
  },
  fromHijri: gregorianOf,
};
