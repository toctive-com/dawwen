// SPDX-License-Identifier: AGPL-3.0-only
// The user's city (E5 F5.6 Behavior 2, D-042). A position of the device only ever becomes one of the bundled cities,
// here, on the device: what is stored and sent is that city's id and its own coordinates (`cityLocation`). Its own
// entry point (`@dawwen/i18n/places`), so the list loads with the screens that need it and not with the first page.
import type { Locale } from '../locale.js';
import { EGYPT_CITIES, WORLD_CITIES } from './cities.js';
import type { City, Coordinates } from './types.js';

export { EGYPT_CITIES, WORLD_CITIES } from './cities.js';
export type { City, Coordinates } from './types.js';

/** Egypt first, then abroad. */
export const CITIES: readonly City[] = [...EGYPT_CITIES, ...WORLD_CITIES];

/** Until the user chooses (F5.6 Behavior 2, onboarding step 4). */
export const DEFAULT_CITY_ID = 'eg-cairo';

/** A device further than this from the chosen city gets a suggestion to change it (F5.6 Behavior 2). */
export const SUGGEST_DISTANCE_KM = 50;

/**
 * A device further than this from every city of the list is somewhere the list does not cover (Istanbul, Nairobi):
 * proposing a city 1,000 km away would be wrong, so the user picks one instead.
 */
export const NEAREST_LIMIT_KM = 100;

const BY_ID = new Map(CITIES.map((city) => [city.id, city]));

export function cityById(id: string | null | undefined): City | undefined {
  return id === null || id === undefined ? undefined : BY_ID.get(id);
}

/** The name to show for `user_settings.location_city`. A value that is not an id of the list is shown as it is. */
export function cityName(value: string, locale: Locale): string {
  return cityById(value)?.name[locale] ?? value;
}

/**
 * The name to show for a city: with its governorate or country when another city of the list has the same name in that
 * language (باريس is a town of the New Valley and the capital of France).
 */
export function cityLabel(city: City, locale: Locale): string {
  const name = city.name[locale];
  const separator = locale === 'ar' ? '، ' : ', ';
  return namesake(locale).has(name) ? `${name}${separator}${city.region[locale]}` : name;
}

const namesakes = new Map<Locale, ReadonlySet<string>>();

function namesake(locale: Locale): ReadonlySet<string> {
  let shared = namesakes.get(locale);
  if (!shared) {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const { name } of CITIES) {
      if (seen.has(name[locale])) twice.add(name[locale]);
      seen.add(name[locale]);
    }
    shared = twice;
    namesakes.set(locale, shared);
  }
  return shared;
}

/**
 * The fields of `settings.update` (group `general`) for a city: its id, its own coordinates (never the device's) and
 * its time zone (onboarding step 4 records `timezone` with the city, 04-features).
 */
export function cityLocation(city: City): {
  location_city: string;
  location_lat: number;
  location_lng: number;
  timezone: string;
} {
  return {
    location_city: city.id,
    location_lat: twoDecimals(city.latitude),
    location_lng: twoDecimals(city.longitude),
    timezone: city.timeZone,
  };
}

const twoDecimals = (degrees: number) => Number(degrees.toFixed(2));

const EARTH_RADIUS_KM = 6371.0088;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance (haversine). */
export function distanceKm(from: Coordinates, to: Coordinates): number {
  const dLat = radians(to.latitude - from.latitude);
  const dLng = radians(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The city of the list closest to a position, and how far it is. */
export function nearestCity(
  position: Coordinates,
  cities: readonly City[] = CITIES,
): { city: City; distanceKm: number } {
  let best: { city: City; distanceKm: number } | undefined;
  for (const city of cities) {
    const distance = distanceKm(position, city);
    if (!best || distance < best.distanceKm) best = { city, distanceKm: distance };
  }
  if (!best) throw new RangeError('No cities to choose from');
  return best;
}

/** What "use my location" found. */
export type CitySuggestion =
  /** The city to propose. */
  | { kind: 'suggest'; city: City }
  /** The chosen city is still right. */
  | { kind: 'same' }
  /** No city of the list within `NEAREST_LIMIT_KM`: the user picks one. */
  | { kind: 'far' };

/**
 * What "use my location" proposes: the nearest city, unless the chosen one (or Cairo, when none is chosen) is still
 * within `SUGGEST_DISTANCE_KM` of the device or is that nearest city already; nothing when the list has no city within
 * `NEAREST_LIMIT_KM`.
 */
export function suggestCity(position: Coordinates, currentId: string | null): CitySuggestion {
  const { city, distanceKm: nearest } = nearestCity(position);
  if (nearest > NEAREST_LIMIT_KM) return { kind: 'far' };
  const current = cityById(currentId ?? DEFAULT_CITY_ID);
  if (current && (current.id === city.id || distanceKm(position, current) <= SUGGEST_DISTANCE_KM)) {
    // With no choice yet, confirming the default is still a choice worth offering.
    return currentId === null ? { kind: 'suggest', city } : { kind: 'same' };
  }
  return { kind: 'suggest', city };
}
