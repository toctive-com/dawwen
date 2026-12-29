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

const BY_ID = new Map(CITIES.map((city) => [city.id, city]));

export function cityById(id: string | null | undefined): City | undefined {
  return id === null || id === undefined ? undefined : BY_ID.get(id);
}

/** The name to show for `user_settings.location_city`. A value that is not an id of the list is shown as it is. */
export function cityName(value: string, locale: Locale): string {
  return cityById(value)?.name[locale] ?? value;
}

/** The fields of `settings.update` (group `general`) for a city: its id and its own coordinates, never the device's. */
export function cityLocation(city: City): {
  location_city: string;
  location_lat: number;
  location_lng: number;
} {
  return {
    location_city: city.id,
    location_lat: twoDecimals(city.latitude),
    location_lng: twoDecimals(city.longitude),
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

/**
 * What "use my location" proposes: the nearest city, unless the chosen one (or Cairo, when none is chosen) is still
 * within `SUGGEST_DISTANCE_KM` of the device or is that nearest city already. Null: nothing to change.
 */
export function suggestCity(position: Coordinates, currentId: string | null): City | null {
  const current = cityById(currentId ?? DEFAULT_CITY_ID);
  const { city } = nearestCity(position);
  if (current && (current.id === city.id || distanceKm(position, current) <= SUGGEST_DISTANCE_KM)) {
    // With no choice yet, confirming the default is still a choice worth offering.
    return currentId === null ? city : null;
  }
  return city;
}
