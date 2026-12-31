// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { ADDRESSES, addressRanges } from './addresses.js';

/** The definition: every match of `ADDRESSES`, as `matchAll` finds them. */
const byMatchAll = (text: string): [number, number][] =>
  [...text.matchAll(ADDRESSES)].map((match) => [match.index, match.index + match[0].length]);

describe('addressRanges', () => {
  test.each([
    ['', []],
    ['no address here', []],
    ['mail a.b@c.org now', [[5, 14]]],
    [
      'see https://x.com/#top and www.y.org/a',
      [
        [4, 22],
        [27, 38],
      ],
    ],
    [
      'HTTPS://X.COM and WWW.Y.ORG',
      [
        [0, 13],
        [18, 27],
      ],
    ],
    [
      'two a@b.co,c@d.co',
      [
        [4, 10],
        [11, 17],
      ],
    ],
    ['a@b', []],
    ['@ :// www', []],
    ['حسن@مثال.com', []],
  ] as const)('%j', (text, ranges) => {
    expect(addressRanges(text)).toEqual(ranges);
    expect(addressRanges(text)).toEqual(byMatchAll(text));
  });

  test('a local part keeps only its last 64 characters, as the regex does', () => {
    const text = `${'a'.repeat(100)}@b.org`;
    expect(addressRanges(text)).toEqual([[36, 106]]);
    expect(addressRanges(text)).toEqual(byMatchAll(text));
  });

  test('a scheme is at most 32 characters before its "://"', () => {
    for (const length of [31, 32, 33, 70]) {
      const text = `x ${'h'.repeat(length)}://x.org`;
      expect(addressRanges(text), String(length)).toEqual(byMatchAll(text));
    }
  });

  test('gives what matchAll gives on 5,000 random texts of address characters', () => {
    // A fixed generator over the characters that make or break an address, so a failure can be replayed.
    const ALPHABET = [
      'a',
      'b',
      'w',
      'W',
      '.',
      '@',
      ':',
      '/',
      '-',
      '_',
      '%',
      '+',
      '1',
      ' ',
      'ح',
      '«',
      '#',
      'www.',
      '://',
    ];
    let seed = 20_261_229;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const misses: string[] = [];
    for (let run = 0; run < 5000; run += 1) {
      const length = 1 + Math.floor(random() * 120);
      const text = Array.from(
        { length },
        () => ALPHABET[Math.floor(random() * ALPHABET.length)] ?? '',
      ).join('');
      if (JSON.stringify(addressRanges(text)) !== JSON.stringify(byMatchAll(text)))
        misses.push(text);
    }
    expect(misses).toEqual([]);
  });

  test('a long text tries the regex near its anchors only', () => {
    // Before, each of 50,000 letters cost a 64-character attempt at a local part: ~100 ms. Now a search for anchors.
    const text = `${'a'.repeat(50_000)} @x ${'b'.repeat(50_000)}`;
    const runs = Array.from({ length: 3 }, () => {
      const started = Date.now();
      addressRanges(text);
      return Date.now() - started;
    });
    expect(Math.min(...runs)).toBeLessThan(25);
    expect(addressRanges(text)).toEqual(byMatchAll(text));
  });
});
