// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import {
  appendSortKey,
  moveSortKeys,
  type Random,
  SORT_KEY_REBALANCE_LENGTH,
  sortKeyBetween,
  type SortKeyChange,
  spreadSortKeys,
} from './sort-key.js';
import { sortKeySchema } from './workspace-commands.js';

/** A seeded generator (mulberry32), so a failing run can be repeated. */
function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const byBytes = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const valid = (key: string) => sortKeySchema.safeParse(key).success;

function expectBetween(before: string | undefined, after: string | undefined, random?: Random) {
  const key = sortKeyBetween(before, after, random);
  expect(valid(key)).toBe(true);
  if (before !== undefined) expect(key > before).toBe(true);
  if (after !== undefined) expect(key < after).toBe(true);
  expect(key.endsWith('0')).toBe(false);
  return key;
}

/** Applies changes to rows and sorts them as `ORDER BY sort_key, id` does. */
function apply(rows: SortKeyChange[], changes: SortKeyChange[]): SortKeyChange[] {
  const next = new Map(changes.map((change) => [change.id, change.sort_key]));
  return rows
    .map((row) => ({ id: row.id, sort_key: next.get(row.id) ?? row.sort_key }))
    .sort((a, b) => byBytes(a.sort_key, b.sort_key) || byBytes(a.id, b.id));
}

test('keys at either end and between the keys of the seed and of sign-up, which end in 0', () => {
  const random = seeded(1);
  for (const [before, after] of [
    [undefined, undefined],
    ['a0', undefined],
    [undefined, 'a0'],
    ['zzz', undefined],
    [undefined, '01'],
    ['a0', 'a1'],
    ['a', 'a0V'],
    ['Z', 'a'],
    ['B', 'a'],
  ] as const) {
    expectBetween(before, after, random);
  }
});

test('two writers that fill the same gap offline make different keys', () => {
  const keys = new Set<string>();
  for (let seed = 0; seed < 500; seed += 1) keys.add(sortKeyBetween('a0', undefined, seeded(seed)));
  expect(keys.size).toBe(500);
});

test('property: any two ordered keys get a key strictly between them', () => {
  const random = seeded(7);
  for (let run = 0; run < 2000; run += 1) {
    const a = sortKeyBetween(undefined, undefined, random) + (run % 3 === 0 ? '' : 'x');
    let b = sortKeyBetween(a, undefined, random);
    if (run % 2 === 0) b = sortKeyBetween(a, b, random);
    expectBetween(a, b, random);
  }
});

test('refuses neighbours out of order, equal, malformed, or with no room below', () => {
  expect(() => sortKeyBetween('b', 'a')).toThrow(RangeError);
  expect(() => sortKeyBetween('a', 'a')).toThrow(RangeError);
  expect(() => sortKeyBetween('a', 'a0')).toThrow(RangeError);
  expect(() => sortKeyBetween(undefined, '000')).toThrow(RangeError);
  expect(() => sortKeyBetween('a-', undefined)).toThrow(RangeError);
});

test('spread keys are ordered, distinct and short, for small and large lists', () => {
  for (const count of [0, 1, 3, 30, 61, 500]) {
    const keys = spreadSortKeys(count, seeded(count));
    expect(keys).toHaveLength(count);
    expect([...keys].sort(byBytes)).toEqual(keys);
    expect(new Set(keys).size).toBe(count);
    for (const key of keys) {
      expect(valid(key)).toBe(true);
      expect(key.length).toBeLessThanOrEqual(SORT_KEY_REBALANCE_LENGTH);
    }
  }
});

const ROWS = (keys: string[]): SortKeyChange[] =>
  keys.map((sort_key, n) => ({ id: `r${String(n)}`, sort_key }));

test('a move between distinct neighbours writes one key', () => {
  const rows = ROWS(['a0', 'a1', 'a2']);
  const changes = moveSortKeys(rows, 0, 1, seeded(3));
  expect(changes).toHaveLength(1);
  expect(apply(rows, changes).map((row) => row.id)).toEqual(['r1', 'r0', 'r2']);
  expect(moveSortKeys(rows, 1, 1)).toEqual([]);
  expect(moveSortKeys(rows, 0, 3)).toEqual([]);
});

test('[F4.1-AC6] rows that two offline devices gave one key can still be moved past each other', () => {
  // Personal, and two businesses that two devices created offline in the same gap with the same key.
  const rows = ROWS(['a0', 'n', 'n']);
  for (const [from, to] of [
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 1],
    [2, 0],
  ] as const) {
    const changes = moveSortKeys(rows, from, to, seeded(from * 3 + to));
    const expected = rows.map((row) => row.id);
    const [moved] = expected.splice(from, 1);
    expected.splice(to, 0, moved ?? '');
    const after = apply(rows, changes);
    // The moved row lands where it was asked to; a tie it leaves behind still sorts by id, and moves again like this.
    expect(after.map((row) => row.id)).toEqual(expected);
  }
});

test('property: long random move sequences keep the order asked for, distinct and short keys', () => {
  const random = seeded(42);
  let rows = ROWS(['a0', 'a1', 'a2', 'a3', 'a4', 'a5']);
  for (let step = 0; step < 3000; step += 1) {
    const from = Math.floor(random() * rows.length);
    // Half of the moves fill the same gap again, the case that makes keys grow fastest.
    const to = step % 2 === 0 ? 1 : Math.floor(random() * rows.length);
    const expected = rows.map((row) => row.id);
    const [moved] = expected.splice(from, 1);
    expected.splice(to, 0, moved ?? '');
    const changes = moveSortKeys(rows, from, to, random);
    rows = apply(rows, changes);
    expect(rows.map((row) => row.id)).toEqual(expected);
    for (const row of rows) {
      expect(valid(row.sort_key)).toBe(true);
      expect(row.sort_key.length).toBeLessThanOrEqual(SORT_KEY_REBALANCE_LENGTH);
    }
    expect(new Set(rows.map((row) => row.sort_key)).size).toBe(rows.length);
  }
});

test('appending stays short: the list is rebalanced when the last key grew too long', () => {
  const random = seeded(9);
  let rows: SortKeyChange[] = [];
  for (let n = 0; n < 400; n += 1) {
    const { sort_key, changes } = appendSortKey(rows, random);
    rows = apply([...rows, { id: `r${String(n).padStart(3, '0')}`, sort_key }], changes);
    expect(sort_key.length).toBeLessThanOrEqual(SORT_KEY_REBALANCE_LENGTH);
  }
  expect(rows.map((row) => row.id)).toEqual(
    Array.from({ length: 400 }, (_, n) => `r${String(n).padStart(3, '0')}`),
  );
  // A key of the cap at the end is replaced instead of failing.
  const long = ROWS(['a0', `z${'z'.repeat(40)}`]);
  const appended = appendSortKey(long, random);
  expect(appended.changes).toHaveLength(2);
  expect(appended.sort_key.length).toBeLessThanOrEqual(SORT_KEY_REBALANCE_LENGTH);
});
