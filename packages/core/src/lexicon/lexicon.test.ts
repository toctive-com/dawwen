// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { EGYPTIAN_LEXICON, lexiconSchema } from './index.js';

test('the data is complete and fits its schema', () => {
  expect(lexiconSchema.parse(EGYPTIAN_LEXICON)).toEqual(EGYPTIAN_LEXICON);
  const { sat: _, ...six } = EGYPTIAN_LEXICON.weekdays;
  expect(lexiconSchema.safeParse({ ...EGYPTIAN_LEXICON, weekdays: six }).success).toBe(false);
  const latin = { ...EGYPTIAN_LEXICON, francoDigits: { '3': ['a'] } };
  expect(lexiconSchema.safeParse(latin).success).toBe(false);
});

test.each(['weekdays', 'dayParts', 'prayers'] as const)(
  'no word of %s has two meanings',
  (list) => {
    const words = Object.values(EGYPTIAN_LEXICON[list]).flat();
    expect(new Set(words).size).toBe(words.length);
  },
);

test('the usual Egyptian form comes first', () => {
  expect(EGYPTIAN_LEXICON.weekdays.sun[0]).toBe('الحد');
  expect(EGYPTIAN_LEXICON.dayParts.afternoon[0]).toBe('بعد الضهر');
  expect(EGYPTIAN_LEXICON.francoDigits['7']).toEqual(['ح']);
});
