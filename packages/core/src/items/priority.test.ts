// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { type ItemPriority, itemPrioritySchema } from '../enums.js';
import { comparePriority, ITEM_PRIORITIES } from './priority.js';

test('[F4.2] priorities are 1 to 4 as they are stored, with no mapping', () => {
  expect(ITEM_PRIORITIES).toEqual([1, 2, 3, 4]);
  for (const priority of ITEM_PRIORITIES) expect(itemPrioritySchema.parse(priority)).toBe(priority);
  for (const other of [0, 5, 2.5, '1'])
    expect(itemPrioritySchema.safeParse(other).success).toBe(false);
});

test('[F4.2] sorting puts 1 first and an unset priority after 4', () => {
  const values: (ItemPriority | null)[] = [null, 4, 1, null, 3, 2];
  expect(values.sort(comparePriority)).toEqual([1, 2, 3, 4, null, null]);
  expect(comparePriority(null, null)).toBe(0);
});
