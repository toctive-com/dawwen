// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { normalizeArabic } from './normalize.js';

test('[F4.1-AC2] spaces, harakat and tatweel do not make another name', () => {
  for (const name of ['المطعم ', ' المطعّم', 'المطـــعم', 'الْمَطْعَمُ', 'المطعم\u00A0']) {
    expect(normalizeArabic(name)).toBe('المطعم');
  }
  expect(normalizeArabic('المصنع')).not.toBe(normalizeArabic('المطعم'));
});

test.each([
  ['أحمد', 'احمد'],
  ['إسلام', 'اسلام'],
  ['آخر', 'اخر'],
  ['ٱلله', 'الله'],
  ['مستشفى', 'مستشفي'],
  ['شاطئ', 'شاطي'],
  ['فاتورة', 'فاتوره'],
  ['مؤسسة', 'موسسه'],
  ['سماء', 'سما'],
])('folds the letters that are spelled in more ways: %s', (typed, folded) => {
  expect(normalizeArabic(typed)).toBe(folded);
});

test('digits become 0–9, Latin letters lower case, and words keep one space', () => {
  expect(normalizeArabic('فرع ١٢ و ۳٤')).toBe('فرع 12 و 34');
  expect(normalizeArabic('  Zayed   KITCHEN ')).toBe('zayed kitchen');
  expect(normalizeArabic('el Ma3adi')).toBe('el ma3adi');
  // Presentation forms, as some keyboards and PDFs give them.
  expect(normalizeArabic('\uFEFB')).toBe('لا');
});

test('other signs stay, so different names stay different', () => {
  expect(normalizeArabic('A&B')).not.toBe(normalizeArabic('A B'));
  expect(normalizeArabic('شخصي')).toBe('شخصي');
});
