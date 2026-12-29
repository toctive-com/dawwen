// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { sortKeyBetween } from './sort-key.js';
import { sortKeySchema } from './workspace-commands.js';

const sorted = (keys: string[]) => [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

function expectBetween(before: string | undefined, after: string | undefined): string {
  const key = sortKeyBetween(before, after);
  expect(sortKeySchema.safeParse(key).success).toBe(true);
  if (before !== undefined) expect(key > before).toBe(true);
  if (after !== undefined) expect(key < after).toBe(true);
  return key;
}

test('the first key, and keys at either end of a list', () => {
  expect(expectBetween(undefined, undefined)).toBe('V');
  expectBetween('a0', undefined);
  expectBetween(undefined, 'a0');
  expectBetween('z', undefined);
  expectBetween('zzz', undefined);
  expectBetween(undefined, '01');
  expectBetween(undefined, '1');
});

test('a key between the keys of the seed and of sign-up, which end in 0', () => {
  expectBetween('a0', 'a1');
  expectBetween('a0', 'a2');
  expectBetween('a', 'a0V');
  expectBetween('a0', 'b');
  expectBetween('Z', 'a');
  expectBetween('9', 'A');
});

test('keys compare by bytes: upper case sorts before lower case', () => {
  expectBetween('B', 'a');
  expect(() => sortKeyBetween('a', 'B')).toThrow(RangeError);
});

test('repeated inserts at one place stay ordered and short', () => {
  // Always right after the first row, the case that makes keys grow fastest.
  const keys = ['a0', 'a1'];
  let after = 'a1';
  for (let n = 0; n < 40; n += 1) {
    after = expectBetween('a0', after);
    keys.push(after);
  }
  expect(sorted(keys)).toEqual(['a0', ...keys.slice(2).reverse(), 'a1']);
  expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(64);
});

test('appending and prepending many times stays within the schema', () => {
  let last = 'a0';
  let first = 'a0';
  for (let n = 0; n < 200; n += 1) {
    last = expectBetween(last, undefined);
    first = expectBetween(undefined, first);
  }
});

test('refuses neighbours out of order, equal, or with no room below', () => {
  expect(() => sortKeyBetween('b', 'a')).toThrow(RangeError);
  expect(() => sortKeyBetween('a', 'a')).toThrow(RangeError);
  expect(() => sortKeyBetween('a', 'a0')).toThrow(RangeError);
  expect(() => sortKeyBetween(undefined, '000')).toThrow(RangeError);
  expect(() => sortKeyBetween('a-', undefined)).toThrow(RangeError);
});
