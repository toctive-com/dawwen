// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { itemStatusSchema, itemTypeSchema } from '../enums.js';
import { hasStatus } from '../items.js';
import {
  assertTransition,
  canTransition,
  CLOSED_ITEM_STATUSES,
  isClosedStatus,
  STATUS_TRANSITIONS,
} from './status-machine.js';

const STATUSES = itemStatusSchema.options;

test('[F4.2] the table of transitions, for every pair of statuses', () => {
  const allowed = STATUSES.flatMap((from) =>
    STATUSES.filter((to) => canTransition('task', from, to)).map((to) => `${from}>${to}`),
  );
  const closed = new Set<string>(CLOSED_ITEM_STATUSES);
  // Every open state goes everywhere else; a closed one only back to an open one.
  const expected = STATUSES.flatMap((from) =>
    STATUSES.filter((to) => to !== from && !(closed.has(from) && closed.has(to))).map(
      (to) => `${from}>${to}`,
    ),
  );
  expect(allowed.sort()).toEqual(expected.sort());
  // Behavior 3 by name: any open state to done, cancelled and someday; done back to todo.
  for (const from of ['inbox', 'todo', 'in_progress', 'waiting'] as const) {
    for (const to of ['done', 'cancelled', 'someday'] as const) {
      expect(canTransition('follow_up', from, to)).toBe(true);
    }
  }
  expect(canTransition('task', 'done', 'todo')).toBe(true);
  expect(canTransition('task', 'done', 'cancelled')).toBe(false);
  expect(canTransition('task', 'todo', 'todo')).toBe(false);
});

test('[F4.2] every allowed step can be taken back, so an undo is never refused', () => {
  for (const from of STATUSES) {
    for (const to of STATUS_TRANSITIONS[from]) expect(STATUS_TRANSITIONS[to]).toContain(from);
  }
});

test('[F4.2-AC2] an item without a status has no transition, and the refusal is E_STATUS_TRANSITION', () => {
  for (const type of itemTypeSchema.options.filter((one) => !hasStatus(one))) {
    for (const to of STATUSES) expect(canTransition(type, null, to)).toBe(false);
    // Also when a broken row has one.
    expect(canTransition(type, 'inbox', 'todo')).toBe(false);
  }
  expect(() => assertTransition('note', null, 'waiting')).toThrow(
    expect.objectContaining({ code: 'E_STATUS_TRANSITION', fields: ['status'] }),
  );
  expect(() => assertTransition('task', 'cancelled', 'done')).toThrow(/E_STATUS_TRANSITION/);
  expect(() => assertTransition('task', 'inbox', 'waiting')).not.toThrow();
});

test('done and cancelled are the closed statuses', () => {
  expect(STATUSES.filter(isClosedStatus)).toEqual(['done', 'cancelled']);
});
