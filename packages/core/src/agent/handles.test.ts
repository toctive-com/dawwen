// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { HANDLE, HANDLE_KINDS, HANDLE_MAX, handleAt, handleKindSchema } from './handles.js';
import { toolCallEventSchema, toolResultEventSchema } from './tool-events.js';

const ID = '0192b0f4-6a4e-7c1d-9b0e-3f2a1c4d5e6f';

describe('[F3.2 Behavior 3a] handles', () => {
  test('the n-th handle of a kind is its letter and n, from 1 to six digits', () => {
    expect(handleAt('item', 1)).toBe('I1');
    expect(handleAt('plan_entry', 12)).toBe('L12');
    expect(handleAt('person', HANDLE_MAX)).toBe('P999999');
    expect(HANDLE.test(handleAt('person', HANDLE_MAX))).toBe(true);
    for (const n of [0, -1, 1.5, HANDLE_MAX + 1, Number.NaN]) {
      expect(() => handleAt('item', n)).toThrow(RangeError);
    }
  });

  test('the kind schema has every kind of the letters', () => {
    expect(handleKindSchema.options).toEqual(Object.keys(HANDLE_KINDS));
  });
});

describe('[F3.2 Behavior 3a] SSE tool events', () => {
  test('tool.call has the handle form, and the ids only in ui', () => {
    const event = {
      type: 'tool.call',
      tool_call_id: ID,
      name: 'items.complete',
      risk: 'write',
      args: { item_ids: ['I1'] },
      ui: { args: { item_ids: [ID] }, entities: [{ handle: 'I1', kind: 'item', id: ID }] },
    };
    expect(toolCallEventSchema.parse(event)).toEqual(event);
    // A refused call has neither a risk nor resolved arguments.
    expect(
      toolCallEventSchema.safeParse({ ...event, risk: null, ui: { args: null, entities: [] } })
        .success,
    ).toBe(true);
  });

  test.each([
    ['an entity without its id', { handle: 'I1', kind: 'item' }],
    ['a kind that has no handles', { handle: 'X1', kind: 'tag', id: ID }],
    ['a UUID as the handle', { handle: ID, kind: 'item', id: ID }],
  ])('tool.result refuses %s', (_case, entity) => {
    expect(
      toolResultEventSchema.safeParse({
        type: 'tool.result',
        tool_call_id: ID,
        name: null,
        status: 'rejected',
        result: { ok: false },
        ui: { entities: [entity] },
      }).success,
    ).toBe(false);
  });
});
