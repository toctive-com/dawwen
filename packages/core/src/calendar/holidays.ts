// SPDX-License-Identifier: AGPL-3.0-only
// The built-in Egyptian calendar (D-041, 02 §7): the national public holidays as curated rows, Ramadan and the Eids
// and the Islamic holidays computed from the Umm al-Qura table. Until T7.2-01 stores them in `calendar_overrides`
// (curated rows under the system tenant, computed rows per tenant), `calendarProvider` builds them from here; after
// it, they seed those rows. A decree that moves a holiday (often to a Thursday) is not edited here: the owner
// confirms the move as a `source='user'` row, which wins (provider.ts).
import type { CalendarDay } from '../time/context.js';
import { normalizeArabic } from '../text/normalize.js';
import { addDays, type LocalDate } from '../time/zone.js';
import {
  DHU_AL_HIJJA,
  egyptMayLag,
  hijriMonthLength,
  hijriMonthStart,
  hijriOf,
  RAMADAN,
  SHAWWAL,
} from './hijri.js';

export const HOLIDAY_KEYS = [
  'coptic_christmas',
  'january_25',
  'sham_el_nessim',
  'sinai_liberation',
  'labour_day',
  'june_30',
  'july_23',
  'armed_forces_day',
  'hijri_new_year',
  'mawlid',
  'arafat',
  'eid_fitr',
  'eid_adha',
  'ramadan',
] as const;
export type HolidayKey = (typeof HOLIDAY_KEYS)[number];

/**
 * What `calendar_overrides.holiday_key` may hold: a snake_case key such as `june_30`. A format and not the list, so a
 * holiday that a later build adds needs no migration, and an older build reads its key as unknown (`holidayKeyOf`).
 */
export const HOLIDAY_KEY_PATTERN = '^[a-z][a-z0-9]*(_[a-z0-9]+)*$';
/** The longest `holiday_key`, in characters. */
export const HOLIDAY_KEY_MAX = 40;

export interface Holiday {
  kind: Extract<CalendarDay['kind'], 'ramadan' | 'eid_fitr' | 'eid_adha' | 'public_holiday'>;
  /** The stored `name` (Arabic) and `name_alt` (English) of its `calendar_overrides` rows. */
  name: string;
  name_alt: string;
  /** Days, the first included. */
  days: number;
  /** How the date is found: a fixed Gregorian day, a Hijri day, or Sham el-Nessim's Easter. */
  date:
    | { calendar: 'gregorian'; month: number; day: number }
    | { calendar: 'hijri'; month: number; day: number }
    | { calendar: 'coptic_easter_monday' };
}

/**
 * The official list (Egypt's labour law and the yearly cabinet decree). The Eid spans are the usual official ones,
 * which a decree often lengthens: the owner then confirms the longer span.
 */
export const HOLIDAYS: Readonly<Record<HolidayKey, Holiday>> = {
  coptic_christmas: {
    kind: 'public_holiday',
    name: 'عيد الميلاد المجيد',
    name_alt: 'Coptic Christmas',
    days: 1,
    date: { calendar: 'gregorian', month: 1, day: 7 },
  },
  january_25: {
    kind: 'public_holiday',
    name: 'عيد الشرطة وثورة ٢٥ يناير',
    name_alt: 'Police Day and 25 January Revolution',
    days: 1,
    date: { calendar: 'gregorian', month: 1, day: 25 },
  },
  sham_el_nessim: {
    kind: 'public_holiday',
    name: 'شم النسيم',
    name_alt: 'Sham el-Nessim',
    days: 1,
    date: { calendar: 'coptic_easter_monday' },
  },
  sinai_liberation: {
    kind: 'public_holiday',
    name: 'عيد تحرير سيناء',
    name_alt: 'Sinai Liberation Day',
    days: 1,
    date: { calendar: 'gregorian', month: 4, day: 25 },
  },
  labour_day: {
    kind: 'public_holiday',
    name: 'عيد العمال',
    name_alt: 'Labour Day',
    days: 1,
    date: { calendar: 'gregorian', month: 5, day: 1 },
  },
  june_30: {
    kind: 'public_holiday',
    name: 'ذكرى ثورة ٣٠ يونيو',
    name_alt: '30 June Revolution',
    days: 1,
    date: { calendar: 'gregorian', month: 6, day: 30 },
  },
  july_23: {
    kind: 'public_holiday',
    name: 'عيد ثورة ٢٣ يوليو',
    name_alt: '23 July Revolution',
    days: 1,
    date: { calendar: 'gregorian', month: 7, day: 23 },
  },
  armed_forces_day: {
    kind: 'public_holiday',
    name: 'عيد القوات المسلحة',
    name_alt: 'Armed Forces Day',
    days: 1,
    date: { calendar: 'gregorian', month: 10, day: 6 },
  },
  hijri_new_year: {
    kind: 'public_holiday',
    name: 'رأس السنة الهجرية',
    name_alt: 'Islamic New Year',
    days: 1,
    date: { calendar: 'hijri', month: 1, day: 1 },
  },
  mawlid: {
    kind: 'public_holiday',
    name: 'المولد النبوي الشريف',
    name_alt: "Prophet's Birthday",
    days: 1,
    date: { calendar: 'hijri', month: 3, day: 12 },
  },
  arafat: {
    kind: 'public_holiday',
    name: 'وقفة عرفات',
    name_alt: 'Arafat Day',
    days: 1,
    date: { calendar: 'hijri', month: DHU_AL_HIJJA, day: 9 },
  },
  eid_fitr: {
    kind: 'eid_fitr',
    name: 'عيد الفطر',
    name_alt: 'Eid al-Fitr',
    days: 3,
    date: { calendar: 'hijri', month: SHAWWAL, day: 1 },
  },
  eid_adha: {
    kind: 'eid_adha',
    name: 'عيد الأضحى',
    name_alt: 'Eid al-Adha',
    days: 4,
    date: { calendar: 'hijri', month: DHU_AL_HIJJA, day: 10 },
  },
  ramadan: {
    kind: 'ramadan',
    name: 'رمضان',
    name_alt: 'Ramadan',
    // The month's own length.
    days: 0,
    date: { calendar: 'hijri', month: RAMADAN, day: 1 },
  },
};

/**
 * Words that name each holiday in a stored `name` or `name_alt`, matched after `normalizeArabic` (so «الأضحى» and
 * «الاضحي», «٦» and «6» are the same). The owner or a decree may write «إجازة ٦ أكتوبر» or «Eid al Adha 2027».
 */
const ALIASES: Readonly<Record<HolidayKey, readonly string[]>> = {
  coptic_christmas: ['عيد الميلاد', 'الكريسماس', 'christmas'],
  january_25: ['25 يناير', 'عيد الشرطة', 'police day', 'january 25', '25 january'],
  sham_el_nessim: ['شم النسيم', 'sham el nessim', 'sham el-nessim', 'sham al-nessim'],
  sinai_liberation: ['سيناء', 'sinai'],
  labour_day: ['عيد العمال', 'labour day', 'labor day'],
  june_30: ['30 يونيو', '30 june', 'june 30'],
  july_23: ['23 يوليو', '23 july', 'july 23'],
  armed_forces_day: ['6 أكتوبر', 'القوات المسلحة', 'armed forces', '6 october', 'october 6'],
  hijri_new_year: ['السنة الهجرية', 'islamic new year', 'hijri new year'],
  mawlid: ['المولد النبوي', 'المولد', 'mawlid', "prophet's birthday"],
  arafat: ['عرفات', 'عرفة', 'arafat', 'arafah'],
  eid_fitr: ['عيد الفطر', 'الفطر', 'eid al-fitr', 'eid al fitr', 'eid ul-fitr'],
  eid_adha: ['عيد الأضحى', 'الأضحى', 'eid al-adha', 'eid al adha', 'eid ul-adha'],
  ramadan: ['رمضان', 'ramadan'],
};

/** Every folded word with its holiday, the longest first, so «المولد النبوي» is tried before «المولد». */
const NAMES: readonly (readonly [string, HolidayKey])[] = HOLIDAY_KEYS.flatMap((key) =>
  [key, HOLIDAYS[key].name, HOLIDAYS[key].name_alt, ...ALIASES[key]].map(
    (word) => [normalizeArabic(word), key] as const,
  ),
).sort(([a], [b]) => b.length - a.length);

export const isHolidayKey = (value: string): value is HolidayKey =>
  (HOLIDAY_KEYS as readonly string[]).includes(value);

/**
 * The built-in holiday a stored row names: its `holiday_key` when it has a valid one, else the holiday whose name,
 * English name, key or alias appears in `name` or `name_alt`, compared after `normalizeArabic`.
 */
export function holidayKeyOf(
  name: string,
  nameAlt?: string | null,
  holidayKey?: string | null,
): HolidayKey | null {
  if (holidayKey && isHolidayKey(holidayKey)) return holidayKey;
  for (const text of [name, nameAlt ?? '']) {
    const folded = normalizeArabic(text);
    if (folded === '') continue;
    const match = NAMES.find(([word]) => folded.includes(word));
    if (match) return match[1];
  }
  return null;
}

/**
 * Easter Sunday of the Coptic (Julian) church, as a Gregorian day: the Julian computus (Meeus), then the 13 days
 * between the calendars, which hold from 1900 to 2099.
 */
export function copticEaster(year: number): LocalDate {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  return addDays({ year, month, day }, 13);
}

/** A built-in row as `core/calendar` serves it: never confirmed, so the explanation says the date may move. */
export interface BuiltInDay extends CalendarDay {
  key: HolidayKey;
  hijri_year: number | null;
  /** For a day of Ramadan, Shawwal or Dhu al-Hijja: Egypt may start that month one day later (hijri.ts). */
  egypt_may_lag: boolean | null;
}

function hijriDay(key: HolidayKey, hijriYear: number): BuiltInDay | null {
  const holiday = HOLIDAYS[key];
  if (holiday.date.calendar !== 'hijri') return null;
  const monthStart = hijriMonthStart(hijriYear, holiday.date.month);
  const length = hijriMonthLength(hijriYear, holiday.date.month);
  if (!monthStart || !length) return null;
  const start = addDays(monthStart, holiday.date.day - 1);
  const days = holiday.days === 0 ? length : holiday.days;
  return {
    key,
    kind: holiday.kind,
    name: holiday.name,
    start,
    end: addDays(start, days - 1),
    // Ramadan, the Eids and the other Islamic holidays come from the Hijri calendar (D-041).
    source: 'computed',
    confirmed: false,
    hijri_year: hijriYear,
    egypt_may_lag: egyptMayLag(hijriYear, holiday.date.month),
  };
}

function gregorianDay(key: HolidayKey, year: number): BuiltInDay | null {
  const holiday = HOLIDAYS[key];
  let start: LocalDate;
  if (holiday.date.calendar === 'gregorian') {
    start = { year, month: holiday.date.month, day: holiday.date.day };
  } else if (holiday.date.calendar === 'coptic_easter_monday') {
    start = addDays(copticEaster(year), 1);
  } else {
    return null;
  }
  return {
    key,
    kind: holiday.kind,
    name: holiday.name,
    start,
    end: addDays(start, holiday.days - 1),
    source: 'curated',
    confirmed: false,
    hijri_year: null,
    egypt_may_lag: null,
  };
}

/**
 * Every built-in row that starts in the Gregorian `year`, in date order. Hijri rows come from the Hijri years that
 * overlap it; a year outside the Hijri table gets only the Gregorian holidays.
 */
export function builtInDays(year: number): BuiltInDay[] {
  const first = hijriOf({ year, month: 1, day: 1 })?.year;
  const last = hijriOf({ year, month: 12, day: 31 })?.year;
  // A Gregorian year touches two Hijri years, sometimes three (2008: 1428–1430).
  const hijriYears =
    first && last ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : [];
  const days = HOLIDAY_KEYS.flatMap((key) => [
    gregorianDay(key, year),
    ...hijriYears.map((hijriYear) => hijriDay(key, hijriYear)),
  ]).filter((day): day is BuiltInDay => day !== null && day.start.year === year);
  return days.sort(
    (a, b) =>
      a.start.year - b.start.year || a.start.month - b.start.month || a.start.day - b.start.day,
  );
}
