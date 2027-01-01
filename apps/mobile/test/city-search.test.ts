// SPDX-License-Identifier: AGPL-3.0-only
// Search in the bundled city list (E5 F5.6 Behavior 2). packages/i18n tests the list itself; here the app folds and
// ranks it, with core's Arabic fold, which packages/i18n may not use (02 §1 rule 2).
import { CAIRO } from '@dawwen/core';
import { CITIES, cityById, DEFAULT_CITY_ID, EGYPT_CITIES } from '@dawwen/i18n/places';
import { searchCities } from '../src/location/search';

const ids = (cities: readonly { id: string }[]) => cities.map(({ id }) => id);

describe('the default city', () => {
  it('Cairo, the default, has the coordinates of core CAIRO', () => {
    const cairo = cityById(DEFAULT_CITY_ID);
    expect(cairo?.name).toEqual({ ar: 'القاهرة', en: 'Cairo' });
    expect(cairo?.latitude).toBe(Number(CAIRO.latitude.toFixed(2)));
    expect(cairo?.longitude).toBe(Number(CAIRO.longitude.toFixed(2)));
  });
});

describe('searchCities', () => {
  it('an empty search lists Egypt first, then abroad, in the reader alphabet', () => {
    const ar = searchCities('', 'ar');
    expect(ar).toHaveLength(CITIES.length);
    expect(ar.slice(0, EGYPT_CITIES.length).every(({ kind }) => kind !== 'world')).toBe(true);
    expect(ar[0]?.name.ar).toBe('أبو رماد');
    const en = searchCities('', 'en');
    expect(en[0]?.name.en).toBe('Abu Ramad');
    expect(en.at(-1)?.kind).toBe('world');
  });

  it('finds a city in Arabic without hamza, ta marbuta or the article', () => {
    expect(ids(searchCities('اسوان', 'ar'))[0]).toBe('eg-aswan');
    expect(ids(searchCities('منصوره', 'ar'))[0]).toBe('eg-mansoura');
    expect(ids(searchCities('سيوه', 'ar'))[0]).toBe('eg-siwa');
    expect(ids(searchCities('  الأقصر ', 'ar'))[0]).toBe('eg-luxor');
  });

  it('finds a city in English or by another spelling, whatever the app language', () => {
    expect(ids(searchCities('aswan', 'ar'))[0]).toBe('eg-aswan');
    expect(ids(searchCities('ASSIUT', 'en'))[0]).toBe('eg-asyut');
    expect(ids(searchCities('sharm', 'en'))[0]).toBe('eg-sharm-el-sheikh');
    expect(ids(searchCities('Mecca', 'en'))[0]).toBe('sa-makkah');
    expect(ids(searchCities('الداخلة', 'ar'))[0]).toBe('eg-mut');
  });

  it('a name that starts with the text comes before a word inside a name, then the region', () => {
    const found = ids(searchCities('sa', 'en'));
    expect(found.slice(0, 3)).toEqual(['eg-safaga', 'eg-sallum', 'eg-port-said']);
    const at = (id: string) => found.indexOf(id);
    // Port Said (a word), then Marsa Alam (inside a word), then Riyadh (Saudi Arabia, the region).
    expect(at('eg-sallum')).toBeLessThan(at('eg-port-said'));
    expect(at('eg-port-said')).toBeLessThan(at('eg-marsa-alam'));
    expect(at('eg-marsa-alam')).toBeLessThan(at('sa-riyadh'));
    // "Red Sea" is a governorate: its towns come after any city named so.
    const redSea = ids(searchCities('red sea', 'en'));
    expect(redSea).toContain('eg-hurghada');
    expect(redSea).toContain('eg-shalatin');
    expect(redSea.every((id) => cityById(id)?.region.en === 'Red Sea')).toBe(true);
  });

  it('Baris in Egypt and Paris abroad share an Arabic name; Egypt comes first', () => {
    expect(ids(searchCities('باريس', 'ar'))).toEqual(['eg-baris', 'fr-paris']);
  });

  it('nothing matches nonsense', () => {
    expect(searchCities('zzzz', 'en')).toEqual([]);
  });
});
