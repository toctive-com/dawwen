// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { DEFAULT_LOCALE, textDirection } from './index.js';

test('the default language is Arabic, right to left', () => {
  expect(DEFAULT_LOCALE).toBe('ar');
  expect(textDirection(DEFAULT_LOCALE)).toBe('rtl');
  expect(textDirection('en')).toBe('ltr');
});
