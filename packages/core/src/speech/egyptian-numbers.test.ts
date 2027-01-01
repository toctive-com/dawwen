// SPDX-License-Identifier: AGPL-3.0-only
// F3.3 Behavior 3: Egyptian number words, the building blocks of the spoken-form preprocessor.
import { describe, expect, test } from 'vitest';
import {
  cardinal,
  clockWords,
  counted,
  decimalWords,
  digitWords,
  hourWord,
  MAX_CARDINAL,
  yearWords,
} from './egyptian-numbers.js';

describe('cardinal', () => {
  test.each([
    [0, 'صفر'],
    [1, 'واحد'],
    [2, 'اتنين'],
    [8, 'تمانية'],
    [11, 'حداشر'],
    [12, 'اتناشر'],
    [18, 'تمنتاشر'],
    [20, 'عشرين'],
    [21, 'واحد وعشرين'],
    [99, 'تسعة وتسعين'],
    [100, 'مية'],
    [200, 'ميتين'],
    [300, 'تلتمية'],
    [400, 'ربعمية'],
    [800, 'تمنمية'],
    [1000, 'ألف'],
    [1500, 'ألف وخمسمية'],
    [2000, 'ألفين'],
    [2325, 'ألفين وتلتمية وخمسة وعشرين'],
    [3000, 'تلات تلاف'],
    [10000, 'عشر تلاف'],
    [11000, 'حداشر ألف'],
    [1_000_000, 'مليون'],
    [2_000_000, 'مليونين'],
    [5_000_000, 'خمسة مليون'],
    [1_000_000_000, 'مليار'],
    [3_000_000_000, 'تلاتة مليار'],
  ])('%i → %s', (n, words) => {
    expect(cardinal(n)).toBe(words);
  });

  test('past MAX_CARDINAL the digits are read one by one', () => {
    expect(cardinal(MAX_CARDINAL + 1)).toBe(digitWords(String(MAX_CARDINAL + 1)));
  });

  test('refuses what is not a whole number', () => {
    expect(() => cardinal(-1)).toThrow(RangeError);
    expect(() => cardinal(1.5)).toThrow(RangeError);
  });
});

describe('counted', () => {
  const task = { singular: 'حاجة', plural: 'حاجات', dual: 'حاجتين', feminine: true };
  const day = { singular: 'يوم', plural: 'أيام', dual: 'يومين', feminine: false };
  test.each([
    [1, task, 'حاجة واحدة'],
    [1, day, 'يوم واحد'],
    [2, task, 'حاجتين'],
    [3, task, 'تلات حاجات'],
    [10, day, 'عشر أيام'],
    [11, day, 'حداشر يوم'],
    [100, day, 'مية يوم'],
    [105, day, 'مية وخمس أيام'],
    [1000, task, 'ألف حاجة'],
  ])('%i', (n, noun, words) => {
    expect(counted(n, noun)).toBe(words);
  });
});

describe('clock and digits', () => {
  test.each([
    [0, 'اتناشر'],
    [1, 'واحدة'],
    [13, 'واحدة'],
    [12, 'اتناشر'],
    [23, 'حداشر'],
  ])('hourWord(%i) → %s', (hour, word) => {
    expect(hourWord(hour)).toBe(word);
  });

  test('clockWords crosses into the next hour with «إلا»', () => {
    expect(clockWords(23, 45)).toBe('اتناشر إلا ربع');
    expect(clockWords(12, 40)).toBe('واحدة إلا تلت');
  });

  test('digitWords reads zero as «زيرو» and skips what is not a digit', () => {
    expect(digitWords('0-10')).toBe('زيرو واحد زيرو');
  });

  test.each([
    [2026, 'ألفين ستة وعشرين'],
    [2000, 'ألفين'],
    [1448, 'ألف ربعمية تمانية وأربعين'],
    [999, 'تسعمية وتسعة وتسعين'],
  ])('yearWords(%i) → %s', (year, words) => {
    expect(yearWords(year)).toBe(words);
  });

  test.each([
    [2, '5', 'اتنين ونص'],
    [0, '5', 'نص'],
    [0, '25', 'ربع'],
    [3, '70', 'تلاتة فاصل سبعة'],
    [0, '05', 'صفر فاصل زيرو خمسة'],
    [4, '', 'أربعة'],
  ])('decimalWords(%i, %s) → %s', (whole, fraction, words) => {
    expect(decimalWords(whole, fraction)).toBe(words);
  });
});

describe('linear time on adversarial input (CodeQL ReDoS, alert 16)', () => {
  test('50,000 zeros and a non-zero digit after the point finish well under 100 ms', () => {
    const fraction = `${'0'.repeat(50_000)}1`;
    const started = Date.now();
    const words = decimalWords(1, fraction);
    expect(Date.now() - started).toBeLessThan(100);
    expect(words.startsWith('واحد فاصل زيرو')).toBe(true);
  });

  test('trailing zeros still go: «2.500» is «اتنين ونص»', () => {
    expect(decimalWords(2, `5${'0'.repeat(50_000)}`)).toBe('اتنين ونص');
  });
});
