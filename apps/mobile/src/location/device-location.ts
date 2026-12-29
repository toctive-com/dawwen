// SPDX-License-Identifier: AGPL-3.0-only
// "Use my location" (E5 F5.6 Behavior 2, D-042): one coarse, foreground fix, turned into a city of the bundled list
// right here. The fix never leaves this function: no state, log, storage or request ever sees it, only the city.
import { type City, suggestCity } from '@dawwen/i18n/places';

export type LocateResult =
  /** The city to propose. */
  | { status: 'suggest'; city: City }
  /** The chosen city is still right (within 50 km). */
  | { status: 'same' }
  /** The user said no, now or before. */
  | { status: 'denied' }
  /** No city of the list within 100 km of the device: the user picks one. */
  | { status: 'far' }
  /** No fix: location off, no signal, or no location on this device. */
  | { status: 'unavailable' };

/** `currentId`: `user_settings.location_city`, null while the user has not chosen. */
export async function locateCity(currentId: string | null): Promise<LocateResult> {
  // Loaded on the first tap: no screen pays for it before.
  const Location = await import('expo-location');
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return { status: 'denied' };
    // The lowest accuracy that still knows the city: a few kilometres (Android asks only for coarse location).
    const { coords } = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Low,
    });
    const found = suggestCity(
      { latitude: coords.latitude, longitude: coords.longitude },
      currentId,
    );
    return found.kind === 'suggest'
      ? { status: 'suggest', city: found.city }
      : { status: found.kind };
  } catch {
    return { status: 'unavailable' };
  }
}
