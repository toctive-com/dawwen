// SPDX-License-Identifier: AGPL-3.0-only
// Prayer times (F5.6 Behavior 1, 02-architecture §7.3): `adhan` with the method of the Egyptian General Authority of
// Survey, computed the same way on a phone, in a browser and on the server, without the network.
import {
  CalculationMethod,
  Coordinates,
  HighLatitudeRule,
  Madhab,
  PolarCircleResolution,
  PrayerTimes as AdhanPrayerTimes,
} from 'adhan';

/** The six times of a day, in their order. Sunrise is not a prayer, but it ends Fajr and the planner needs it. */
export const PRAYER_NAMES = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
export type PrayerName = (typeof PRAYER_NAMES)[number];

/** `time_prefs.prayer_method` (02 §2.14.2). Only Egypt's for now. */
export type PrayerMethod = 'egyptian';

/** A day of the calendar where the user is. Month 1–12. */
export interface PrayerDate {
  year: number;
  month: number;
  day: number;
}

/** The city's coordinates in degrees (`user_settings.location_lat/lng`, never the device's; D-042). */
export interface PrayerLocation {
  latitude: number;
  longitude: number;
}

/** The times of one day, as instants. Display them in the user's zone. */
export type DayPrayerTimes = Readonly<Record<PrayerName, Date>>;

/** The default when the user has chosen no city (F5.6 Behavior 2). */
export const CAIRO: Readonly<PrayerLocation> = Object.freeze({
  latitude: 30.0444,
  longitude: 31.2357,
});

/** «السحور» (F2.4 R17) and `religious_prefs.ramadan_profile.suhoor_offset_min` (E7 F7.2): Fajr − 60 min. */
export const DEFAULT_SUHOOR_OFFSET_MIN = 60;

/** «الإمساك» as Egyptian imsakiyas print it: 20 min before the Fajr adhan. */
export const DEFAULT_IMSAK_OFFSET_MIN = 20;

const MINUTE = 60_000;

/** Enough for a server that plans a few hundred users of the same cities a month ahead. */
const CACHE_LIMIT = 1024;
const cache = new Map<string, readonly number[]>();

function parameters(method: PrayerMethod, coordinates: Coordinates) {
  switch (method) {
    case 'egyptian': {
      // Fajr 19.5°, Isha 17.5°. `adhan` adds a minute to Dhuhr that Egypt does not print (SPIKE-09).
      const params = CalculationMethod.Egyptian();
      params.methodAdjustments.dhuhr = 0;
      params.madhab = Madhab.Shafi;
      // Never decisive in Egypt (22–32° N); for a city of the world-city list it is adhan's own advice.
      params.highLatitudeRule = HighLatitudeRule.recommended(coordinates);
      params.polarCircleResolution = PolarCircleResolution.AqrabYaum;
      return params;
    }
  }
}

function assertDate({ year, month, day }: PrayerDate): void {
  const valid =
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= 1900 &&
    year <= 2200 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (!valid) throw new RangeError(`Not a date between 1900 and 2200: ${year}-${month}-${day}`);
}

function assertLocation({ latitude, longitude }: PrayerLocation): void {
  const valid =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  if (!valid) throw new RangeError(`Not a location: ${latitude}, ${longitude}`);
}

function compute(
  date: PrayerDate,
  location: PrayerLocation,
  method: PrayerMethod,
): readonly number[] {
  const coordinates = new Coordinates(location.latitude, location.longitude);
  // `adhan` reads the day from the local getters of the `Date`, so the day is built in the process's zone (SPIKE-09:
  // a UTC midnight is the day before west of Greenwich). Noon, because some zones skip midnight when the clocks move.
  const day = new Date(2000, 0, 1, 12);
  day.setFullYear(date.year, date.month - 1, date.day);
  const times = new AdhanPrayerTimes(coordinates, day, parameters(method, coordinates));
  const instants = PRAYER_NAMES.map((name) => times[name].getTime());
  if (instants.some((instant) => !Number.isFinite(instant))) {
    throw new RangeError(
      `No prayer times at ${location.latitude}, ${location.longitude} on that day`,
    );
  }
  return instants;
}

/**
 * The prayer times of `date` at `location`, rounded to the minute as `adhan` does. The result is the same in every
 * process zone and on every platform. Results are cached per method, place and day.
 */
export function prayerTimes(
  date: PrayerDate,
  location: PrayerLocation = CAIRO,
  method: PrayerMethod = 'egyptian',
): DayPrayerTimes {
  assertDate(date);
  assertLocation(location);
  const key = `${method}|${location.latitude}|${location.longitude}|${date.year}-${date.month}-${date.day}`;
  let instants = cache.get(key);
  if (instants) {
    // Most recently used last, so the oldest entry is the first one dropped.
    cache.delete(key);
  } else {
    instants = compute(date, location, method);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  }
  cache.set(key, instants);
  // Fresh `Date`s each time: a caller that changes one cannot change the cache.
  const entries = PRAYER_NAMES.map(
    (name, index) => [name, new Date(instants[index] as number)] as const,
  );
  return Object.freeze(Object.fromEntries(entries) as Record<PrayerName, Date>);
}

/** `prayerTimes` bound to one place, in the shape the date resolver's context takes (F2.4). */
export function prayerTimesAt(
  location: PrayerLocation = CAIRO,
  method: PrayerMethod = 'egyptian',
): (date: PrayerDate) => DayPrayerTimes {
  assertLocation(location);
  return (date) => prayerTimes(date, location, method);
}

/** «الفطار»: the Maghrib adhan (F5.6 Behavior 4, E7 F7.2). */
export function iftarTime(
  date: PrayerDate,
  location: PrayerLocation = CAIRO,
  method: PrayerMethod = 'egyptian',
) {
  return prayerTimes(date, location, method).maghrib;
}

function beforeFajr(
  offsetMin: number,
  date: PrayerDate,
  location: PrayerLocation,
  method: PrayerMethod,
): Date {
  if (!Number.isInteger(offsetMin) || offsetMin < 0 || offsetMin > 240) {
    throw new RangeError(`Not a number of minutes between 0 and 240: ${offsetMin}`);
  }
  return new Date(prayerTimes(date, location, method).fajr.getTime() - offsetMin * MINUTE);
}

/** «الإمساك»: the end of the meal before the fast, `offsetMin` before the Fajr adhan of `date`. */
export function imsakTime(
  date: PrayerDate,
  location: PrayerLocation = CAIRO,
  offsetMin: number = DEFAULT_IMSAK_OFFSET_MIN,
  method: PrayerMethod = 'egyptian',
): Date {
  return beforeFajr(offsetMin, date, location, method);
}

/** «السحور»: the suhoor anchor, `offsetMin` before the Fajr adhan of `date` (`ramadan_profile.suhoor_offset_min`). */
export function suhoorTime(
  date: PrayerDate,
  location: PrayerLocation = CAIRO,
  offsetMin: number = DEFAULT_SUHOOR_OFFSET_MIN,
  method: PrayerMethod = 'egyptian',
): Date {
  return beforeFajr(offsetMin, date, location, method);
}

/** Forgets the cached days. For tests that change the process's zone, and nothing else. */
export function clearPrayerCache(): void {
  cache.clear();
}
