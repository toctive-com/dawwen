// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { DATE_LEXICON, DATE_LEXICON_VERSION } from './date-lexicon.js';

/** As for `eg-spelling-variants`: a change to the lexicon without a version bump fails. */
const DIGESTS: Readonly<Record<number, string>> = {
  1: '187e3cb3',
};

function digest(): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(DATE_LEXICON)) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const formsOf = (entry: (typeof DATE_LEXICON)[number]) => [
  ...entry.ar,
  ...entry.en,
  ...entry.franco,
];

describe('Egyptian date lexicon (T2.4-07)', () => {
  test('the lexicon digest matches its version', () => {
    expect(DIGESTS[DATE_LEXICON_VERSION]).toBe(digest());
  });

  test('entry ids are unique and every entry has a form', () => {
    const ids = DATE_LEXICON.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of DATE_LEXICON) expect(formsOf(entry).length, entry.id).toBeGreaterThan(0);
  });

  test('Franco forms are Latin and English forms are lower case', () => {
    for (const entry of DATE_LEXICON) {
      for (const form of entry.franco) expect(form, entry.id).toMatch(/^[a-z0-9' -]+$/u);
      for (const form of entry.en) expect(form, entry.id).toMatch(/^[a-z0-9' .-]+$/u);
      for (const form of entry.ar) expect(form, entry.id).toMatch(/\p{Script=Arabic}/u);
    }
  });

  test.each([
    'today',
    'tomorrow',
    'day_after_tomorrow',
    'yesterday',
    'weekday_sat',
    'weekday_sun',
    'weekday_mon',
    'weekday_tue',
    'weekday_wed',
    'weekday_thu',
    'weekday_fri',
    'week_end',
    'month_end',
    'part_morning',
    'part_after_dhuhr',
    'part_night',
    'ramadan',
    'eid',
    'next',
    'asap',
  ])('%s has Arabic, code-switched and Franco forms', (id) => {
    const entry = DATE_LEXICON.find((candidate) => candidate.id === id);
    expect(entry?.ar.length).toBeGreaterThan(0);
    expect(entry?.en.length).toBeGreaterThan(0);
    expect(entry?.franco.length).toBeGreaterThan(0);
  });

  test('every part of the day, Hijri event and fuzzy kind of WhenSpec v1 has a word', () => {
    const parts = new Set<string>();
    const events = new Set<string>();
    const fuzzy = new Set<string>();
    for (const entry of DATE_LEXICON) {
      for (const fact of entry.facts) {
        if (fact.field === 'part_of_day') for (const part of fact.parts) parts.add(part);
        if (fact.field === 'hijri_event') for (const event of fact.events) events.add(event);
        if (fact.field === 'fuzzy') fuzzy.add(fact.fuzzy);
      }
    }
    // `asr`… `isha` and the `before_`/`after_` forms come from the prayer table; the rest are listed.
    for (const part of [
      'early_morning',
      'morning',
      'noon',
      'afternoon',
      'evening',
      'night',
      'late_night',
      'midnight',
      'work_end',
      'fajr',
      'dhuhr',
      'asr',
      'maghrib',
      'isha',
      'before_fajr',
      'before_maghrib',
      'after_isha',
      'jumuah',
      'after_jumuah',
      'suhoor',
      'before_iftar',
      'iftar',
      'after_iftar',
      'taraweeh',
      'after_taraweeh',
    ]) {
      expect(parts.has(part), part).toBe(true);
    }
    expect([...events].toSorted()).toEqual(
      [
        'eid',
        'eid_adha',
        'eid_fitr',
        'ramadan',
        'ramadan_end',
        'ramadan_last_ten',
        'ramadan_start',
      ].toSorted(),
    );
    expect([...fuzzy].toSorted()).toEqual(['asap', 'coming_period', 'soon']);
  });
});
