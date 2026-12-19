// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import * as entry from './index.js';

test('the entry point loads', () => {
  expect(entry).toBeDefined();
});
