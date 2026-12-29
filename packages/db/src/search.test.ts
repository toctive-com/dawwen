// SPDX-License-Identifier: AGPL-3.0-only
import { queryKeys, wordKeys } from '@dawwen/core';
import { expect, test } from 'vitest';
import {
  itemSearchVector,
  lexeme,
  MAX_INDEXED_CHARS,
  MAX_VECTOR_BYTES,
  searchQuery,
  searchVector,
  wordAlternatives,
} from './search.js';

/** Distinct words of 90 consonants, whose keys are long: a body that would pass the 1 MB of a tsvector. */
const hugeBody = (): string => {
  const letters = [...'بتجحخدرزسشعغفقكلمن'];
  let state = 1;
  const next = () => (state = (state * 48_271) % 2_147_483_647);
  return Array.from({ length: 10_000 }, () =>
    Array.from({ length: 90 }, () => letters[next() % letters.length]).join(''),
  ).join(' ');
};

test('a lexeme is quoted, with its quotes doubled and backslashes escaped', () => {
  expect(lexeme('فاتوره')).toBe("'فاتوره'");
  expect(lexeme("3'ada")).toBe("'3''ada'");
  expect(lexeme('a\\b')).toBe("'a\\\\b'");
});

test('a word gives its folded word (A), its stem (B) and its sound key (C) at its position', () => {
  const keys = wordKeys('الفواتير');
  expect(searchVector(['الفواتير'])).toBe(
    [
      `${lexeme(keys.word)}:1A`,
      `${lexeme(keys.stem)}:1B`,
      ...keys.sounds.map((sound) => `${lexeme(sound)}:1C`),
    ].join(' '),
  );
});

test('a key that is also another key of the same word is written once, with the higher weight', () => {
  // A number is its own stem and sound key.
  expect(searchVector(['12'])).toBe("'12':1A");
});

test('the same key at several words keeps every position, and positions run on over the texts', () => {
  const vector = searchVector(['فاتوره', 'فاتوره']);
  expect(vector).toContain("'فاتوره':1A,2A");
});

test('the names of tags and people are indexed before a long body', () => {
  const vector = itemSearchVector({
    title: 'دفتر',
    body: `${'كلمة '.repeat(MAX_INDEXED_CHARS / 5)}مخفية`,
    tags: ['موردين'],
    people: ['سيد'],
  });
  expect(vector).toContain("'موردين':2A");
  expect(vector).toContain("'سيد':3A");
  expect(vector).not.toContain("'مخفية'");
});

test('an item is found by its title, body, tags and people', () => {
  const vector = itemSearchVector({
    title: 'فاتورة الكهرباء',
    body: 'قبل الخميس',
    tags: ['محل'],
    people: ['أحمد حسان Ahmed'],
  });
  for (const word of ['فاتوره', 'الخميس', 'محل', 'احمد', 'ahmed']) {
    expect(vector).toContain(`'${word}':`);
  }
});

test('words too long for Postgres are left out, and a very long text stops at 10,000 words', () => {
  expect(searchVector(['ا'.repeat(101)])).toBe('');
  const long = searchVector([Array.from({ length: 10_050 }, (_, i) => `w${i}`).join(' ')]);
  expect(long).toContain("'w9999':10000A");
  expect(long).not.toContain("'w10000'");
});

test('a vector stays far below the 1 MB of Postgres, whatever the body', () => {
  const vector = searchVector([hugeBody()]);
  expect(Buffer.byteLength(vector)).toBeGreaterThan(MAX_VECTOR_BYTES / 2);
  // The literal is larger than the stored vector: quotes, weights and digits of every position.
  const lexemes = [...vector.matchAll(/'((?:[^']|'')*)':(\S+)/gu)];
  const stored = lexemes.reduce(
    (sum, [, text = '', at = '']) => sum + Buffer.byteLength(text) + 7 + 2 * at.split(',').length,
    0,
  );
  expect(stored).toBeLessThanOrEqual(MAX_VECTOR_BYTES);
});

test('only the first characters of long texts are read, cut after a whole word, in bounded time', () => {
  const filler = 'كلمة '.repeat(MAX_INDEXED_CHARS / 5 - 1);
  const vector = searchVector(['العنوان', `${filler}مخفية`, 'وسم']);
  expect(vector).toContain("'العنوان':1A");
  expect(vector).not.toContain("'مخفية'");
  // The budget is spent by the body: a later text is not read either.
  expect(vector).not.toContain("'وسم'");
  const cut = searchVector([`${'ب'.repeat(MAX_INDEXED_CHARS - 3)} طويلة`]);
  expect(cut).not.toContain("'طو");
  const started = performance.now();
  searchVector([hugeBody()]);
  expect(performance.now() - started).toBeLessThan(1000);
});

test('a key keeps at most 256 positions', () => {
  const vector = searchVector([Array.from({ length: 300 }, () => 'x1').join(' ')]);
  const positions = /'x1':(\S+)/.exec(vector)?.[1]?.split(',');
  expect(positions).toHaveLength(256);
});

test('a search finds each word by any of its keys, all words or any', () => {
  const words = queryKeys('فاتورة في الكهرباء');
  expect(words).toHaveLength(2);
  const [first, second] = words.map((keys) => wordAlternatives(keys).map(lexeme).join(' | '));
  expect(searchQuery(words, '&')).toBe(`(${first}) & (${second})`);
  expect(searchQuery(words, '|')).toBe(`(${first}) | (${second})`);
  expect(searchQuery([], '&')).toBe('');
});

test('the alternatives of a word have no repeats and no key too long for Postgres', () => {
  expect(wordAlternatives(wordKeys('12'))).toEqual(['12']);
  expect(searchQuery([wordKeys('ب'.repeat(101))], '&')).toBe('');
});
