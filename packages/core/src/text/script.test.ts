// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { detectScript } from './script.js';

test.each([
  ['المطعم', 'arab'],
  ['مطبخ زايد', 'arab'],
  ['المطعّم ', 'arab'],
  ['ورشة ٢٠٢٦', 'arab'],
  ['مطبخ زايد El', 'arab'],
  ['Zayed Kitchen', 'latn'],
  ['Studio 54', 'latn'],
  ['Kahwet Sayed', 'latn'],
  ['el mat3am', 'franco'],
  ['Kahwet 3am Sayed', 'franco'],
  ['7assan', 'franco'],
  ["3'ada", 'franco'],
  ['ma2fool', 'franco'],
  ['Zayed مطبخ El Sheikh', 'latn'],
  ['2026', 'latn'],
  ['B2B Sales', 'latn'],
  ['H2O', 'latn'],
  ['4x4 Garage', 'latn'],
  ['3D Print', 'latn'],
  ['mp3 shop', 'latn'],
  ['W3 Agency', 'latn'],
  ['Mo2 Store', 'franco'],
  ['ﻣﻄﻌﻢ', 'arab'],
])('%j is %s', (text, script) => {
  expect(detectScript(text)).toBe(script);
});
