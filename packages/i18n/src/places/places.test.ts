// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  CITIES,
  cityById,
  cityLocation,
  cityName,
  DEFAULT_CITY_ID,
  distanceKm,
  EGYPT_CITIES,
  nearestCity,
  SUGGEST_DISTANCE_KM,
  suggestCity,
  WORLD_CITIES,
} from './index.js';

/** Egypt's extent, with a little margin: Halaib (22.2° N), the Mediterranean (31.7° N), Sallum (25° E), Taba (35° E). */
const EGYPT = { south: 21.9, north: 31.8, west: 24.6, east: 37 };
const ARABIC = /^[\u0600-\u06FF ]+$/;
const LATIN = /^[A-Za-z .'-]+$/;
const twoDecimals = (degrees: number) => Number(degrees.toFixed(2)) === degrees;
const ids = (cities: readonly { id: string }[]) => cities.map(({ id }) => id);

describe('the dataset', () => {
  test('ids and GeoNames ids are unique, and an id starts with its country', () => {
    expect(new Set(ids(CITIES)).size).toBe(CITIES.length);
    expect(new Set(CITIES.map(({ geonameId }) => geonameId)).size).toBe(CITIES.length);
    for (const { id } of EGYPT_CITIES) expect(id).toMatch(/^eg-[a-z-]+$/);
    for (const { id } of WORLD_CITIES) expect(id).toMatch(/^(?!eg-)[a-z]{2}-[a-z-]+$/);
  });

  test('every city has an Arabic and an English name and region', () => {
    for (const { name, region, id } of CITIES) {
      expect(name.ar, id).toMatch(ARABIC);
      expect(region.ar, id).toMatch(ARABIC);
      expect(name.en, id).toMatch(LATIN);
      expect(region.en, id).toMatch(LATIN);
    }
  });

  test('coordinates have two decimals, the precision of user_settings (D-042)', () => {
    for (const { latitude, longitude, id } of CITIES) {
      expect(twoDecimals(latitude) && twoDecimals(longitude), id).toBe(true);
      expect(Math.abs(latitude)).toBeLessThanOrEqual(90);
      expect(Math.abs(longitude)).toBeLessThanOrEqual(180);
    }
  });

  test('every Egyptian city lies inside Egypt and in Africa/Cairo', () => {
    for (const { latitude, longitude, timeZone, id } of EGYPT_CITIES) {
      expect(latitude, id).toBeGreaterThanOrEqual(EGYPT.south);
      expect(latitude, id).toBeLessThanOrEqual(EGYPT.north);
      expect(longitude, id).toBeGreaterThanOrEqual(EGYPT.west);
      expect(longitude, id).toBeLessThanOrEqual(EGYPT.east);
      expect(timeZone, id).toBe('Africa/Cairo');
    }
  });

  test('cities abroad lie outside Egypt and have a zone the device knows', () => {
    for (const { latitude, longitude, timeZone, id } of WORLD_CITIES) {
      const inside =
        latitude >= EGYPT.south &&
        latitude <= EGYPT.north &&
        longitude >= EGYPT.west &&
        longitude <= EGYPT.east;
      expect(inside, id).toBe(false);
      expect(() => new Intl.DateTimeFormat('en', { timeZone })).not.toThrow();
    }
  });

  test('one capital for each of the 27 governorates (F5.6 Behavior 2)', () => {
    const capitals = EGYPT_CITIES.filter(({ kind }) => kind === 'capital');
    expect(capitals).toHaveLength(27);
    expect(new Set(capitals.map(({ region }) => region.en)).size).toBe(27);
    // A town belongs to a governorate of the list.
    const governorates = new Set(capitals.map(({ region }) => region.en));
    for (const town of EGYPT_CITIES.filter(({ kind }) => kind === 'town')) {
      expect(governorates.has(town.region.en), town.id).toBe(true);
    }
  });

  test('the far towns the spec names are there', () => {
    for (const id of [
      'eg-shalatin',
      'eg-siwa',
      'eg-farafra',
      'eg-abu-simbel',
      'eg-sharm-el-sheikh',
    ]) {
      expect(cityById(id)?.kind, id).toBe('town');
    }
  });

  test('a town is there because it is far from its capital: more than 50 km', () => {
    const capitalOf = new Map(
      EGYPT_CITIES.filter(({ kind }) => kind === 'capital').map((city) => [city.region.en, city]),
    );
    for (const town of EGYPT_CITIES.filter(({ kind }) => kind === 'town')) {
      const capital = capitalOf.get(town.region.en);
      expect(capital, town.id).toBeDefined();
      if (capital) {
        expect(distanceKm(town, capital), town.id).toBeGreaterThan(SUGGEST_DISTANCE_KM);
      }
    }
  });
});

describe('lookups', () => {
  test('cityName shows the name in the reader language, and an unknown value as it is', () => {
    expect(cityName('eg-aswan', 'ar')).toBe('أسوان');
    expect(cityName('eg-aswan', 'en')).toBe('Aswan');
    expect(cityName('Giza', 'en')).toBe('Giza');
    expect(cityById(null)).toBeUndefined();
    expect(cityById('nowhere')).toBeUndefined();
    expect(cityById(DEFAULT_CITY_ID)?.name).toEqual({ ar: 'القاهرة', en: 'Cairo' });
  });

  test('cityLocation gives the id and the coordinates of the city, nothing else', () => {
    const aswan = cityById('eg-aswan');
    expect(aswan).toBeDefined();
    if (!aswan) return;
    expect(cityLocation(aswan)).toEqual({
      location_city: 'eg-aswan',
      location_lat: aswan.latitude,
      location_lng: aswan.longitude,
    });
  });
});

describe('distance and nearest city', () => {
  test('distanceKm is the great-circle distance', () => {
    const cairo = { latitude: 30.04, longitude: 31.24 };
    expect(distanceKm(cairo, cairo)).toBe(0);
    // Cairo–Aswan is about 680 km as the crow flies.
    const aswan = { latitude: 24.09, longitude: 32.9 };
    expect(distanceKm(cairo, aswan)).toBeGreaterThan(660);
    expect(distanceKm(cairo, aswan)).toBeLessThan(700);
    expect(distanceKm(cairo, aswan)).toBeCloseTo(distanceKm(aswan, cairo), 9);
  });

  test('a position finds the city it is in, also with the precision of a GPS fix', () => {
    for (const city of CITIES) {
      const fix = { latitude: city.latitude + 0.0031234, longitude: city.longitude - 0.0021234 };
      expect(nearestCity(fix).city.id).toBe(city.id);
    }
  });

  test('a fix in the desert near Siwa finds Siwa, not the capital of Matrouh', () => {
    expect(nearestCity({ latitude: 29.1, longitude: 25.7 }).city.id).toBe('eg-siwa');
  });

  test('nearestCity needs at least one city', () => {
    expect(() => nearestCity({ latitude: 0, longitude: 0 }, [])).toThrow(RangeError);
  });
});

describe('suggestCity (F5.6 Behavior 2)', () => {
  const aswanFix = { latitude: 24.1012345, longitude: 32.8912345 };
  const nearCairo = { latitude: 30.0612345, longitude: 31.2812345 };

  test('suggests the nearest city when the chosen one is more than 50 km away', () => {
    expect(suggestCity(aswanFix, 'eg-cairo')?.id).toBe('eg-aswan');
  });

  test('suggests nothing when the chosen city is near enough or is the nearest', () => {
    expect(suggestCity(nearCairo, 'eg-cairo')).toBeNull();
    expect(suggestCity(aswanFix, 'eg-aswan')).toBeNull();
    // Giza is 10 km from Cairo: under 50 km the choice stays.
    expect(suggestCity({ latitude: 30.01, longitude: 31.21 }, 'eg-cairo')).toBeNull();
  });

  test('with no city chosen, it always proposes one, also Cairo', () => {
    expect(suggestCity(nearCairo, null)?.id).toBe('eg-cairo');
    expect(suggestCity(aswanFix, null)?.id).toBe('eg-aswan');
  });

  test('an unknown stored value is replaced by the nearest city', () => {
    expect(suggestCity(nearCairo, 'Giza')?.id).toBe('eg-cairo');
  });
});
