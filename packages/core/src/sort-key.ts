// SPDX-License-Identifier: AGPL-3.0-only
// Fractional indexing for `sort_key` (02 §2 "Ordering"): a row moves by getting a key between its new neighbours, so no
// other row is renumbered and two devices that reorder offline never conflict on the same rows. Every key ends in a few
// random digits, so two devices that fill the same gap offline make two different keys, not one key twice.

/** The digits of a key, in byte order: keys compare as strings, as `ORDER BY sort_key` does with the C collation. */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** `sortKeySchema` allows 64 characters. */
const MAX_LENGTH = 64;
/** The random digits at the end of every key: 61 × 62³ ≈ 14.5 million, so two writers in one gap practically never meet. */
const SUFFIX_LENGTH = 4;
/**
 * A key longer than this makes `moveSortKeys` and `appendSortKey` give the whole list new, evenly spread keys instead: a
 * gap that is filled again and again would otherwise grow its keys up to the cap of the schema.
 */
export const SORT_KEY_REBALANCE_LENGTH = 24;

/** `Math.random` by default; tests pass a seeded one. */
export type Random = () => number;

const pick = (random: Random, from: number) =>
  DIGITS[from + Math.floor(random() * (DIGITS.length - from))] ?? 'z';

/** Never ends in "0", so there is always room below a key. */
function suffix(random: Random): string {
  let digits = '';
  for (let n = 1; n < SUFFIX_LENGTH; n += 1) digits += pick(random, 0);
  return digits + pick(random, 1);
}

function digit(char: string): number {
  const value = DIGITS.indexOf(char);
  if (value < 0) throw new RangeError(`Not a sort key digit: ${JSON.stringify(char)}`);
  return value;
}

/** Bytes, not the locale: `localeCompare` would put "a" before "B". */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A key above `low` (`''`: no lower bound) and below `high` (`undefined`: no upper bound). */
function between(low: string, high: string | undefined): string {
  if (high === undefined) {
    // Above `low`: the middle of what is left above its first digit, else keep that digit and go one deeper.
    const first = low === '' ? -1 : digit(low[0] ?? '');
    if (DIGITS.length - first > 1) return DIGITS[Math.ceil((first + DIGITS.length) / 2)] ?? '';
    return (low[0] ?? '') + between(low.slice(1), undefined);
  }
  let shared = 0;
  while (shared < low.length && low[shared] === high[shared]) shared += 1;
  const prefix = high.slice(0, shared);
  const top = digit(high[shared] ?? '');
  if (shared === low.length) {
    // `low` ends here: anything below the next digit of `high` that is not empty.
    if (top > 1) return prefix + (DIGITS[Math.floor(top / 2)] ?? '');
    if (top === 1) return prefix + '0' + between('', undefined);
    // A "0" of `high` leaves nothing below it at this place: go one deeper under it.
    return prefix + '0' + between('', high.slice(shared + 1) || never(low, high));
  }
  const bottom = digit(low[shared] ?? '');
  if (top - bottom > 1) return prefix + (DIGITS[Math.floor((bottom + top) / 2)] ?? '');
  // Neighbouring digits: keep the lower one and go above the rest of `low`.
  return prefix + (low[shared] ?? '') + between(low.slice(shared + 1), undefined);
}

function never(low: string, high: string): never {
  throw new RangeError(
    `No sort key fits between ${JSON.stringify(low)} and ${JSON.stringify(high)}`,
  );
}

/**
 * A `sort_key` between two neighbours: `before` sorts above the new row, `after` below it. Leave one out at the start or
 * the end of the list, both for the first row. The key ends in random digits (see `SUFFIX_LENGTH`). Throws when
 * `before` does not sort above `after` (two rows may share a key after offline writes: `moveSortKeys` handles that), or
 * when the key would be longer than the schema allows.
 */
export function sortKeyBetween(
  before?: string,
  after?: string,
  random: Random = Math.random,
): string {
  for (const key of [before, after]) {
    if (key !== undefined && !/^[0-9A-Za-z]+$/.test(key)) {
      throw new RangeError(`Not a sort key: ${JSON.stringify(key)}`);
    }
  }
  if (before !== undefined && after !== undefined && compare(before, after) >= 0) {
    throw new RangeError(`${JSON.stringify(before)} does not sort before ${JSON.stringify(after)}`);
  }
  if (after !== undefined && /^0*$/.test(after)) never(before ?? '', after);
  // The middle differs from `after` by a lower digit, so nothing appended to it reaches `after`.
  const key = between(before ?? '', after) + suffix(random);
  if (key.length > MAX_LENGTH) throw new RangeError('The sort key became too long');
  return key;
}

/**
 * `count` new keys in order, spread evenly over the same number of leading digits, each with its random end. Used to
 * rebalance a whole list.
 */
export function spreadSortKeys(count: number, random: Random = Math.random): string[] {
  let width = 1;
  while (DIGITS.length ** width < 2 * (count + 1)) width += 1;
  const range = DIGITS.length ** width;
  return Array.from({ length: count }, (_, n) => {
    let value = Math.floor(((n + 1) * range) / (count + 1));
    let digits = '';
    for (let place = 0; place < width; place += 1) {
      digits = (DIGITS[value % DIGITS.length] ?? '0') + digits;
      value = Math.floor(value / DIGITS.length);
    }
    return digits + suffix(random);
  });
}

export interface SortKeyChange {
  id: string;
  sort_key: string;
}

/** Every row a new key in the given order, but only the ones that change. */
function rebalance(order: readonly SortKeyChange[], random: Random): SortKeyChange[] {
  const keys = spreadSortKeys(order.length, random);
  return order
    .map((row, n) => ({ id: row.id, sort_key: keys[n] ?? '' }))
    .filter((change, n) => change.sort_key !== order[n]?.sort_key);
}

const fits = (key: string) => key.length <= SORT_KEY_REBALANCE_LENGTH;

/**
 * The keys to write when `rows` (in their order) get `rows[from]` moved to place `to`. Usually one key, between its new
 * neighbours. When there is no gap there, because two rows share a key (two devices wrote the same one offline) or a
 * neighbour sorts wrong, or when the key would grow past `SORT_KEY_REBALANCE_LENGTH`, every row gets a new, evenly
 * spread key in the new order.
 */
export function moveSortKeys(
  rows: readonly SortKeyChange[],
  from: number,
  to: number,
  random: Random = Math.random,
): SortKeyChange[] {
  const moved = rows[from];
  if (!moved || to < 0 || to >= rows.length || to === from) return [];
  const order = rows.filter((_, n) => n !== from);
  order.splice(to, 0, moved);
  const before = order[to - 1]?.sort_key;
  const after = order[to + 1]?.sort_key;
  if (before === undefined || after === undefined || compare(before, after) < 0) {
    try {
      const key = sortKeyBetween(before, after, random);
      if (fits(key)) return [{ id: moved.id, sort_key: key }];
    } catch {
      // No key fits there: rebalance below.
    }
  }
  return rebalance(order, random);
}

/**
 * The key of a new row at the end of `rows`, and the keys that other rows need first when the list had to be rebalanced
 * to make room (see `moveSortKeys`).
 */
export function appendSortKey(
  rows: readonly SortKeyChange[],
  random: Random = Math.random,
): { sort_key: string; changes: SortKeyChange[] } {
  const last = rows.at(-1)?.sort_key;
  try {
    const key = sortKeyBetween(last, undefined, random);
    if (fits(key)) return { sort_key: key, changes: [] };
  } catch {
    // Too long: rebalance below.
  }
  const keys = spreadSortKeys(rows.length + 1, random);
  return {
    sort_key: keys.at(-1) ?? '',
    changes: rows
      .map((row, n) => ({ id: row.id, sort_key: keys[n] ?? '' }))
      .filter((change, n) => change.sort_key !== rows[n]?.sort_key),
  };
}
