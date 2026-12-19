// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { milestonesOf } from './check-commands.ts';

test('reads the milestone of each task row', () => {
  const plan = [
    '| ID | Task | Size | Depends on | Milestone |',
    '| T0.5-17 | Settings \\| groups | M | T0.5-26 | M0 |',
    '| T1.2-3 | Text about T0.5-17 (M4) | S | — | M1 |',
    '| T1.2-04 | retired |',
  ].join('\n');
  expect([...milestonesOf(plan)]).toEqual([
    ['T0.5-17', 'M0'],
    ['T1.2-3', 'M1'],
  ]);
});
