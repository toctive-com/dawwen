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
])('%j is %s', (text, script) => {
  expect(detectScript(text)).toBe(script);
});
