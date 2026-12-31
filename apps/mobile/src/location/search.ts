// SPDX-License-Identifier: AGPL-3.0-only
// Search in the bundled city list (E5 F5.6 Behavior 2): in Arabic or English whatever the language of the app, folded
// as every other search of the plan (core `normalizeArabic`), so «اسوان» finds أسوان and «منصوره» finds المنصورة.
import { normalizeArabic } from '@dawwen/core';
import type { Locale } from '@dawwen/i18n';
import { type City, EGYPT_CITIES, WORLD_CITIES } from '@dawwen/i18n/places';

/** Letters and digits only, words split by one space. */
const fold = (text: string) =>
  normalizeArabic(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

interface Folded {
  city: City;
  names: readonly string[];
  region: string;
  key: string;
}

const prepared = new Map<Locale, readonly Folded[]>();

function foldedFor(locale: Locale): readonly Folded[] {
  const known = prepared.get(locale);
  if (known) return known;
  const other: Locale = locale === 'ar' ? 'en' : 'ar';
  const sorted = (cities: readonly City[]) =>
    cities
      .map((city) => ({
        city,
        names: [city.name[locale], city.name[other], ...(city.aliases ?? [])].map(fold),
        region: `${fold(city.region[locale])} ${fold(city.region[other])}`,
        // The order of the reader's alphabet. Folded text compares the same on every engine, unlike `Intl.Collator`.
        key: fold(city.name[locale]),
      }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const folded = [...sorted(EGYPT_CITIES), ...sorted(WORLD_CITIES)];
  prepared.set(locale, folded);
  return folded;
}

/**
 * The cities for a search, best first: a name that starts with the text, then a word of a name, then a name that
 * contains it, then the governorate or country. An empty search lists Egypt, then abroad, each in alphabetical order.
 */
export function searchCities(query: string, locale: Locale): City[] {
  const all = foldedFor(locale);
  const text = fold(query);
  if (text === '') return all.map(({ city }) => city);
  const rankOf = ({ names, region }: Folded) => {
    if (names.some((name) => name.startsWith(text))) return 0;
    if (names.some((name) => name.split(' ').some((word) => word.startsWith(text)))) return 1;
    if (names.some((name) => name.includes(text))) return 2;
    if (region.includes(text)) return 3;
    return undefined;
  };
  const ranked: { city: City; rank: number; at: number }[] = [];
  all.forEach((entry, at) => {
    const rank = rankOf(entry);
    if (rank !== undefined) ranked.push({ city: entry.city, rank, at });
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ city }) => city);
}
