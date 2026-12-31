// SPDX-License-Identifier: AGPL-3.0-only
import type { Locale } from '../locale.js';

/** One city of the bundled list (`cities.ts`). */
export interface City {
  /** Stable: `user_settings.location_city` holds it (02 §2.2). Country code, then the English name. */
  id: string;
  /** `capital`: seat of an Egyptian governorate. `town`: an Egyptian town far from its capital. `world`: abroad. */
  kind: 'capital' | 'town' | 'world';
  name: Readonly<Record<Locale, string>>;
  /** The governorate in Egypt, the country abroad. */
  region: Readonly<Record<Locale, string>>;
  /** Degrees, two decimals: the centre of the city, never a person's position (D-042). */
  latitude: number;
  longitude: number;
  /** IANA zone of the city. */
  timeZone: string;
  /** The GeoNames entry the coordinates come from: https://www.geonames.org/<geonameId>. */
  geonameId: number;
  /** Other spellings people search for, in any language. */
  aliases?: readonly string[];
}

/** A position in degrees. */
export interface Coordinates {
  latitude: number;
  longitude: number;
}
