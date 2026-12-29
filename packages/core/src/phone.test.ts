// SPDX-License-Identifier: AGPL-3.0-only
// Phone parsing of F4.4 "Tests": Egyptian mobile, landline and international numbers.
import { expect, test } from 'vitest';
import { phoneE164Schema } from './people.js';
import { normalizePhone } from './phone.js';

test.each([
  // Mobiles of the four networks, as people type them.
  ['01012345678', '+201012345678'],
  ['010 1234 5678', '+201012345678'],
  ['010-1234-5678', '+201012345678'],
  ['(010) 1234 5678', '+201012345678'],
  ['01112345678', '+201112345678'],
  ['01212345678', '+201212345678'],
  ['01512345678', '+201512345678'],
  // With the country code in every usual shape.
  ['+201012345678', '+201012345678'],
  ['+20 10 1234 5678', '+201012345678'],
  ['+20 010 1234 5678', '+201012345678'],
  ['00201012345678', '+201012345678'],
  ['0020 10 1234 5678', '+201012345678'],
  ['+2 010 1234 5678', '+201012345678'],
  ['002 01012345678', '+201012345678'],
  ['201012345678', '+201012345678'],
  ['tel:+201012345678', '+201012345678'],
  // Arabic-Indic and Persian digits.
  ['٠١٠١٢٣٤٥٦٧٨', '+201012345678'],
  ['٠١٠ ١٢٣٤ ٥٦٧٨', '+201012345678'],
  ['+٢٠ ١٠ ١٢٣٤ ٥٦٧٨', '+201012345678'],
  ['۰۱۰۱۲۳۴۵۶۷۸', '+201012345678'],
  // Landlines with their area codes.
  ['02 2345 6789', '+20223456789'],
  ['0223456789', '+20223456789'],
  ['03 4567890', '+2034567890'],
  ['040 1234567', '+20401234567'],
  ['088 2345678', '+20882345678'],
  ['015 1234567', '+20151234567'],
  ['0020 2 2345 6789', '+20223456789'],
  // Numbers of other countries keep their code.
  ['+44 20 7946 0958', '+442079460958'],
  ['+971 50 123 4567', '+971501234567'],
  ['00966 50 123 4567', '+966501234567'],
])('[F4.4] %s → %s', (typed, e164) => {
  const result = normalizePhone(typed);
  expect(result).toEqual({ ok: true, e164 });
  expect(phoneE164Schema.safeParse(e164).success).toBe(true);
});

test('[F4.4-AC2] "01012345678" is +201012345678 and "12345" is rejected', () => {
  expect(normalizePhone('01012345678')).toEqual({ ok: true, e164: '+201012345678' });
  expect(normalizePhone('12345')).toEqual({ ok: false, reason: 'invalid' });
});

test.each([
  '12345',
  '0101234567', // a digit short
  '010123456789', // a digit long
  '01612345678', // no such network
  '01312345678', // no such network
  '+20 10 1234 567',
  '0000000000',
  'Hassan',
  'abc 123',
  '+',
])('[F4.4] %s is not a phone number', (typed) => {
  expect(normalizePhone(typed)).toEqual({ ok: false, reason: 'invalid' });
});

test.each(['', '   ', '\u00A0'])('[F4.4] an empty field is empty, not invalid', (typed) => {
  expect(normalizePhone(typed)).toEqual({ ok: false, reason: 'empty' });
});

test('[F4.4] another default region reads a local number as its own', () => {
  expect(normalizePhone('050 123 4567', 'AE')).toEqual({ ok: true, e164: '+971501234567' });
  // A number with its code ignores the region.
  expect(normalizePhone('+201012345678', 'AE')).toEqual({ ok: true, e164: '+201012345678' });
});
