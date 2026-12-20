// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { isInWindow } from './window.js';

const now = new Date('2026-12-20T12:00:00Z');
const at = (text: string) => new Date(text);

test.each([
  ['2026-12-13T12:00:00.000Z', true],
  ['2026-12-13T11:59:59.999Z', false],
  ['2026-12-20T12:00:00.000Z', true],
  ['2030-01-01T00:00:00.000Z', true],
])('7 days: %s is inside: %s', (moment, inside) => {
  expect(isInWindow({ days: 7 }, at(moment), now)).toBe(inside);
});

test.each([
  ['2026-10-21T12:00:00.000Z', true],
  ['2026-10-21T11:59:59.999Z', false],
  ['2027-02-18T12:00:00.000Z', true],
  ['2027-02-18T12:00:00.001Z', false],
])('60 days back and ahead: %s is inside: %s', (moment, inside) => {
  expect(isInWindow({ days: 60, ahead: 60 }, at(moment), now)).toBe(inside);
});
