// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { numbersIn, toWesternDigits } from './digits.js';

describe('toWesternDigits / numbersIn', () => {
  test.each([
    ['7 حاجات', ['7']],
    ['٧ حاجات و١٢', ['7', '12']],
    ['۵۰۰ جنيه', ['500']],
    ['৫০০ টাকা', ['500']],
    ['५०० रुपये', ['500']],
    ['full-width ９８', ['98']],
    ['math 𝟓𝟎', ['50']],
    ['Thai ๓', ['3']],
    ['مفيش أرقام', []],
  ])('%s', (text, numbers) => {
    expect(numbersIn(text)).toEqual(numbers);
  });

  test('keeps everything that is not a digit', () => {
    expect(toWesternDigits('كلم ০১০১২৩৪৫৬৭৮ بكرة')).toBe('كلم 01012345678 بكرة');
  });
});
