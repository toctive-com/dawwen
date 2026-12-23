// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { countsIn } from './tenants.js';

test('real tenants count in their own caps, synthetic tenants only in the ops cap', () => {
  expect(countsIn('ai', false)).toBe(true);
  expect(countsIn('whatsapp', false)).toBe(true);
  expect(countsIn('ops', false)).toBe(false);
  expect(countsIn('ai', true)).toBe(false);
  expect(countsIn('whatsapp', true)).toBe(false);
  expect(countsIn('ops', true)).toBe(true);
});
