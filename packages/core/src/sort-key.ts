// SPDX-License-Identifier: AGPL-3.0-only
// Fractional indexing for `sort_key` (02 §2 "Ordering"): a row moves by getting a key between its new neighbours, so no
// other row is renumbered and two devices that reorder offline never conflict on the same rows.

/** The digits of a key, in byte order: keys compare as strings, as `ORDER BY sort_key` does with the C collation. */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** `sortKeySchema` allows 64 characters. */
const MAX_LENGTH = 64;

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
 * the end of the list, both for the first row. Throws when `before` does not sort above `after`, or when no key fits
 * (only below a key of zeros, which this function never makes).
 */
export function sortKeyBetween(before?: string, after?: string): string {
  for (const key of [before, after]) {
    if (key !== undefined && !/^[0-9A-Za-z]+$/.test(key)) {
      throw new RangeError(`Not a sort key: ${JSON.stringify(key)}`);
    }
  }
  if (before !== undefined && after !== undefined && compare(before, after) >= 0) {
    throw new RangeError(`${JSON.stringify(before)} does not sort before ${JSON.stringify(after)}`);
  }
  if (after !== undefined && /^0*$/.test(after)) never(before ?? '', after);
  const key = between(before ?? '', after);
  if (key.length > MAX_LENGTH) throw new RangeError('The sort key became too long');
  return key;
}
