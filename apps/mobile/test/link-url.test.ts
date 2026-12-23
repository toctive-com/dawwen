// SPDX-License-Identifier: AGPL-3.0-only
import { isEmail, westernDigits } from '../src/auth/messages';
import { tokenOfUrl } from '../src/auth/link-url';

const TOKEN = 'a'.repeat(21) + '-_' + 'b'.repeat(20);

test.each([
  [`https://dawwen.example.com/auth/verify#t=${TOKEN}`, TOKEN],
  [`dawwen://auth/verify#x=1&t=${TOKEN}`, TOKEN],
  ['https://dawwen.example.com/auth/verify', undefined],
  [`https://dawwen.example.com/auth/verify?t=${TOKEN}`, undefined],
  ['https://dawwen.example.com/auth/verify#t=short', undefined],
  [null, undefined],
])('the token of %s', (url, token) => {
  expect(tokenOfUrl(url)).toBe(token);
});

test('Arabic-Indic and Persian digits become the digits that the API reads', () => {
  expect(westernDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
  expect(westernDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
  expect(westernDigits('12a٣')).toBe('12a3');
});

test.each([
  ['owner@example.com', true],
  ['owner@example', false],
  ['owner example@example.com', false],
  [`${'a'.repeat(250)}@b.co`, false],
])('%s is an email: %s', (text, expected) => {
  expect(isEmail(text)).toBe(expected);
});
