// SPDX-License-Identifier: AGPL-3.0-only
// The title table shared by the name fold and the mention normalizer (T2.6-01).
import { expect, test } from 'vitest';
import { normalizePersonName } from './person-name.js';
import { isVocative, leadingTitleOf, trailingTitleOf } from './titles.js';

test.each([
  ['استاذ', 'ustaz'],
  ['ا.', 'ustaz'],
  ['ا/', 'ustaz'],
  ['د.', 'doctor'],
  ['م/', 'engineer'],
  ['dr.', 'doctor'],
  ['الباشمهندس', 'engineer'],
  ['الحجه', 'hajj'],
  ['الواد', 'boy'],
  ['ا', null],
  ['د', null],
  ['حسن', null],
] as const)('leading «%s» → %s', (word, title) => {
  expect(leadingTitleOf(word, 'name')).toBe(title);
  expect(leadingTitleOf(word, 'mention')).toBe(title);
});

test('mention-only spellings are not part of alias_norm', () => {
  for (const [word, title] of [
    ['استاز', 'ustaz'],
    ['يسطا', null],
    ['اسطا', 'usta'],
    ['7ag', 'hajj'],
    ['me3alem', 'moallem'],
    ['مادام', 'madam'],
  ] as const) {
    expect(leadingTitleOf(word, 'name')).toBeNull();
    expect(leadingTitleOf(word, 'mention')).toBe(title);
  }
  // The stored name keeps them, so stored keys do not change without a backfill.
  expect(normalizePersonName('أستاز حسن')).toBe('استاز حسن');
  expect(trailingTitleOf('hanim', 'name')).toBeNull();
  expect(trailingTitleOf('hanim', 'mention')).toBe('hanem');
});

test('trailing titles and the vocative', () => {
  expect(trailingTitleOf('باشا', 'name')).toBe('pasha');
  expect(trailingTitleOf('بك', 'name')).toBe('bey');
  expect(trailingTitleOf('حسن', 'mention')).toBeNull();
  expect(isVocative('يا', 'name')).toBe(true);
  expect(isVocative('yaa', 'name')).toBe(false);
  expect(isVocative('yaa', 'mention')).toBe(true);
  expect(isVocative('ياسر', 'mention')).toBe(false);
});
