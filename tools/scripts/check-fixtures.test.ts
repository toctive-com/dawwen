// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { findPersonalData, isFixture } from './check-fixtures.ts';

// Samples are assembled from parts, so this file holds no complete number.
const mobile = ['010', '1234', '5678'];
const nationalId = ['2990101', '0112345'].join('');
const arabic = (text: string) =>
  text.replace(/\d/g, (digit) => String.fromCharCode(0x0660 + Number(digit)));

test.each([
  ['plain', mobile.join('')],
  ['spaced', mobile.join(' ')],
  ['international', `+20 ${mobile.join('-').slice(1)}`],
  ['international with 00', `0020${mobile.join('').slice(1)}`],
  ['Arabic digits', arabic(mobile.join(''))],
])('finds a mobile number: %s', (_name, number) => {
  expect(findPersonalData(`كلمني على ${number} بكرة`)).toEqual(['Egyptian mobile number']);
});

test('finds national IDs and real email addresses', () => {
  expect(findPersonalData(`الرقم ${nationalId}.`)).toEqual(['Egyptian national ID']);
  expect(findPersonalData(arabic(nationalId))).toEqual(['Egyptian national ID']);
  expect(findPersonalData(['someone', 'mail.com'].join('@'))).toEqual(['email address']);
});

test.each([
  'اجتماع الساعة ٣ يوم 2027-01-10T10:00:00',
  'owner@example.com, a@sub.example.org, b@shop.test',
  '01900000-0000-7000-8000-000000000001',
  'الميزانية 1500000 جنيه',
  '12345678901234',
])('accepts %s', (text) => {
  expect(findPersonalData(text)).toEqual([]);
});

test('recognises fixture files', () => {
  expect(isFixture('packages/testing/src/ai/fixtures.ts')).toBe(true);
  expect(isFixture('packages/ai/src/__fixtures__/a.json')).toBe(true);
  expect(isFixture('tools/evals/fixtures/b.json')).toBe(true);
  expect(isFixture('tools/scripts/check-fixtures.ts')).toBe(false);
});
