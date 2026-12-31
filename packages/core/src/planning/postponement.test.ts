// SPDX-License-Identifier: AGPL-3.0-only
// The M1 clauses of the F5.4 counting rule (T5.3-01): a locked `scheduled_for` moved later, a due date pushed later.
import { expect, test } from 'vitest';
import { isPostponement } from './postponement.js';

test.each([
  ['a locked day moved later', 'scheduled_for', '2027-01-14', '2027-01-17', true, true],
  ['a free day moved later', 'scheduled_for', '2027-01-14', '2027-01-17', false, false],
  ['a due date pushed later, locked or not', 'due', '2027-01-14', '2027-01-17', false, true],
  ['[F5.4-AC5] a due date moved earlier', 'due', '2027-01-17', '2027-01-14', false, false],
  ['a locked day moved earlier', 'scheduled_for', '2027-01-17', '2027-01-14', true, false],
  ['the same day', 'due', '2027-01-14', '2027-01-14', true, false],
  ['an item that just gets a day', 'scheduled_for', null, '2027-01-14', true, false],
  ['across a year', 'due', '2027-12-31', '2028-01-02', false, true],
] as const)('%s', (_, field, from, to, locked, counts) => {
  expect(isPostponement({ field, from, to, locked })).toBe(counts);
});
