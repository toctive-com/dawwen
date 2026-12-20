// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { findRefused, isAllowed } from './check-licences.ts';

test.each(['MIT', 'MIT OR GPL-2.0', '(BSD-3-Clause OR GPL-2.0)', 'MIT AND (SSPL-1.0 OR ISC)'])(
  'allows %s',
  (expression) => {
    expect(isAllowed(expression)).toBe(true);
  },
);

test.each([
  'GPL-2.0-only',
  'SSPL-1.0',
  'MIT AND SSPL-1.0',
  'MIT OR ISC AND',
  '(MIT',
  'MIT ISC',
  'Apache-2.0 WITH Commons-Clause',
  'SEE LICENSE IN LICENSE.md',
  'UNLICENSED',
  'Unknown',
  '',
])('refuses "%s"', (expression) => {
  expect(isAllowed(expression)).toBe(false);
});

test('[F0.1-AC5] names the refused packages', () => {
  const report = {
    MIT: [{ name: 'fine', versions: ['1.0.0'] }],
    'BUSL-1.1': [{ name: 'closed', versions: ['2.0.0', '3.0.0'] }],
  };
  expect(findRefused(report)).toEqual(['closed@2.0.0, 3.0.0: BUSL-1.1']);
});

test('a licence that was read by hand counts only for that version', () => {
  const report = { Unknown: [{ name: 'css-value', versions: ['0.0.1', '0.0.2'] }] };
  expect(findRefused(report)).toEqual(['css-value@0.0.2: Unknown']);
});
