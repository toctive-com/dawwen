// SPDX-License-Identifier: AGPL-3.0-only
// What Settings → Time & prayer (E0 F0.9, T0.9-03) shows, from the synced `user_settings` row: no React here, so the
// tests read it directly. Narrow entries of @dawwen/core only: the index would bring every command with it.
import { builtInDays, type BuiltInDay, HOLIDAYS } from '@dawwen/core/calendar';
import { CAIRO, type DayPrayerTimes, type PrayerLocation, prayerTimes } from '@dawwen/core/prayer';
import { type GroupSettings, readSettings, type SettingsGroup } from '@dawwen/core/settings/groups';
import { addDays, compareDates, DEFAULT_ZONE, isoDate, type LocalDate } from '@dawwen/core/zone';
import type { Day, Locale } from '@dawwen/i18n';
import { cityById } from '@dawwen/i18n/places';

/** The columns of `user_settings` that the section reads. Groups arrive as JSON text from the device's database. */
export interface TimeSettingsRow {
  /** `user_settings.location_city`: the id of a city of the bundled list, null until one is chosen. */
  location_city: string | null;
  numerals: string | null;
  location_lat: number | null;
  location_lng: number | null;
  /** SQLite has no booleans: 1, 0 or null (not answered yet, which counts as off, D-038). */
  religious_features_enabled: number | boolean | null;
  time_prefs: string | null;
  planning_prefs: string | null;
  religious_prefs: string | null;
}

export const TIME_SETTINGS_QUERY =
  'SELECT location_city, numerals, location_lat, location_lng, religious_features_enabled, time_prefs, planning_prefs, religious_prefs FROM user_settings LIMIT 1';

/** A group of the row with its defaults; a value that is missing or broken reads as its default (`readSettings`). */
export function groupOf<G extends SettingsGroup>(group: G, text: string | null | undefined) {
  let stored: unknown;
  try {
    stored = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    stored = undefined;
  }
  return readSettings(group, stored);
}

/**
 * Where the prayer times are computed: the chosen city's own coordinates, which are all that is stored (D-042), and
 * Cairo until a city is chosen (F5.6 Behavior 2).
 */
export function prayerPlace(
  row: Pick<TimeSettingsRow, 'location_lat' | 'location_lng'> | undefined,
) {
  const latitude = row?.location_lat;
  const longitude = row?.location_lng;
  return typeof latitude === 'number' && typeof longitude === 'number'
    ? { latitude, longitude }
    : CAIRO;
}

/**
 * The zone of the chosen city (Cairo's until one is chosen). "Today" of the prayer table and of the holidays is the
 * city's day: the travel prompt (T0.9-02) can move `user_settings.timezone` without moving the city.
 */
export function cityZone(locationCity: string | null | undefined): string {
  return cityById(locationCity)?.timeZone ?? DEFAULT_ZONE;
}

/** The effective religious switches (D-038, F5.6 Behavior 7): each feature needs the main switch too. */
export interface ReligiousSwitches {
  /** `religious_features_enabled`; null (not answered yet) counts as off. */
  isOn: boolean;
  /** The next-prayer chip, the calendar markers and the prayer table. */
  prayerDisplay: boolean;
  /** Planner prayer blocks and the quiet window after the adhan. */
  prayerAnchors: boolean;
  jumuahBlock: boolean;
}

/** The columns of the religious features as the device's SQLite gives them: 1/0/null and JSON text. */
export type ReligiousColumns = Pick<
  TimeSettingsRow,
  'religious_features_enabled' | 'religious_prefs'
>;

/** The same columns as Postgres and core readers take them: a boolean and a parsed object (or null). */
export interface NormalizedReligiousColumns {
  /** Null (not answered yet, D-038) and 0 are false. */
  religious_features_enabled: boolean;
  /** Null when the column is empty, not JSON, or not an object: the readers then use the defaults. */
  religious_prefs: Record<string, unknown> | null;
}

/**
 * The device row in the shape of the server's row. Core readers (`readReligiousPrefs` of
 * packages/core/planning/prefs.ts, PR #270) accept only `=== true` and parsed objects, so the app must always go
 * through this first: passing the SQLite `1` or the JSON text straight would read as "off" and "defaults".
 */
export function normalizeReligiousColumns(
  row: ReligiousColumns | undefined,
): NormalizedReligiousColumns {
  const enabled = row?.religious_features_enabled;
  let prefs: unknown = row?.religious_prefs ?? null;
  if (typeof prefs === 'string') {
    try {
      prefs = JSON.parse(prefs);
    } catch {
      prefs = null;
    }
  }
  const isObject = typeof prefs === 'object' && prefs !== null && !Array.isArray(prefs);
  return {
    religious_features_enabled: enabled === 1 || enabled === true,
    religious_prefs: isObject ? (prefs as Record<string, unknown>) : null,
  };
}

/**
 * The switches as the app applies them, from the device row. Until PR #270 is on main the gate is computed here; the
 * swap to `readReligiousPrefs` must pass it `normalizeReligiousColumns(row)`, never the raw row.
 */
export function religiousSwitches(row: ReligiousColumns | undefined): ReligiousSwitches {
  const columns = normalizeReligiousColumns(row);
  const religious = readSettings('religious_prefs', columns.religious_prefs);
  const isOn = columns.religious_features_enabled;
  return {
    isOn,
    prayerDisplay: isOn && religious.features.prayer_display,
    prayerAnchors: isOn && religious.features.prayer_anchors,
    jumuahBlock: isOn && religious.features.jumuah_block,
  };
}

/**
 * Whether the table of today's prayers shows: the main switch and `features.prayer_display` (D-038, F5.6 Behavior 7).
 * The times themselves are always computed, because «بعد الضهر» needs them either way.
 */
export function showsPrayerTimes(row: ReligiousColumns | undefined): boolean {
  return religiousSwitches(row).prayerDisplay;
}

/** The five prayers of the table; sunrise is not a prayer. */
export const TABLE_PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type TablePrayer = (typeof TABLE_PRAYERS)[number];

export interface PrayerRow {
  prayer: TablePrayer;
  at: Date;
  isNext: boolean;
}

/** Today's five prayers at `place`, the next one after `now` marked (none after Isha). */
export function todaysPrayers(today: LocalDate, place: PrayerLocation, now: Date): PrayerRow[] {
  const times: DayPrayerTimes = prayerTimes(today, place);
  const next = TABLE_PRAYERS.find((prayer) => times[prayer].getTime() > now.getTime());
  return TABLE_PRAYERS.map((prayer) => ({ prayer, at: times[prayer], isNext: prayer === next }));
}

/** A day of the given weekday (0 is Sunday), for naming weekdays with `format.weekday`. 2026-12-27 is a Sunday. */
export const dayOfWeekday = (weekday: number): Day =>
  isoDate(addDays({ year: 2026, month: 12, day: 27 }, weekday)) as Day;

/** The seven days in the order of the user's week (`time_prefs.week_start`, Saturday by default, D-036). */
export const weekOrder = (weekStart: number): number[] =>
  Array.from({ length: 7 }, (_, index) => (weekStart + index) % 7);

/**
 * The days off are not stored: they are the days that are not in `time_prefs.work_days` (D-097). Turning a day off on
 * or off is a new `work_days`; null when that would leave no workday, which the settings refuse.
 */
export function toggleDayOff(workDays: readonly number[], day: number): number[] | null {
  const next = workDays.includes(day)
    ? workDays.filter((workDay) => workDay !== day)
    : [...workDays, day].sort((a, b) => a - b);
  return next.length === 0 ? null : next;
}

/** One holiday as the section lists it. */
export interface HolidayRow {
  key: BuiltInDay['key'];
  name: string;
  start: Day;
  end: Day;
  /** Computed from the Hijri calendar, so Egypt's sighting may move it by a day (D-041). */
  mayMove: boolean;
}

/**
 * The built-in holidays (D-041) that are not over by `today`, for the next year: the curated national days and the
 * Islamic holidays from the Hijri calendar. Decree moves to confirm come with `calendar_overrides` (T7.2-01).
 */
export function upcomingHolidays(today: LocalDate, locale: Locale): HolidayRow[] {
  const until = addDays(today, 365);
  // Last year's too: Ramadan or an Eid that started in December may still be going on.
  return [today.year - 1, today.year, today.year + 1]
    .flatMap((year) => builtInDays(year))
    .filter((day) => compareDates(day.end, today) >= 0 && compareDates(day.start, until) < 0)
    .map((day) => ({
      key: day.key,
      name: locale === 'ar' ? HOLIDAYS[day.key].name : HOLIDAYS[day.key].name_alt,
      start: isoDate(day.start) as Day,
      end: isoDate(day.end) as Day,
      mayMove: day.source === 'computed',
    }));
}

type ReviewSlot = GroupSettings<'planning_prefs'>['weekly_review_slot'];

/** How the weekly review slot reads (D-039): a time, or an offset from a prayer, or its fallback time without them. */
export type ReviewSlotText =
  | { kind: 'at'; weekday: number; time: string }
  | {
      kind: 'after' | 'before';
      weekday: number;
      minutes: number;
      /** `jumuah` for Dhuhr on a Friday (02 §2.14.2). */
      prayer: Exclude<TablePrayer, 'fajr'> | 'jumuah';
    };

export function reviewSlotText(slot: ReviewSlot, isReligious: boolean): ReviewSlotText {
  if (slot.anchor === 'time') return { kind: 'at', weekday: slot.weekday, time: slot.time };
  if (!isReligious) return { kind: 'at', weekday: slot.weekday, time: slot.fallback_time };
  return {
    kind: slot.offset_min < 0 ? 'before' : 'after',
    weekday: slot.weekday,
    minutes: Math.abs(slot.offset_min),
    prayer: slot.anchor === 'dhuhr' && slot.weekday === 5 ? 'jumuah' : slot.anchor,
  };
}
