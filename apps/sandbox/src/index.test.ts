// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { isSandboxOperation } from './index.js';

test('accepts only the operations of the spool protocol', () => {
  expect(isSandboxOperation('audio.normalize')).toBe(true);
  expect(isSandboxOperation('shell.exec')).toBe(false);
  expect(isSandboxOperation(undefined)).toBe(false);
});
