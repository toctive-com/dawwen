// SPDX-License-Identifier: AGPL-3.0-only
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { handleOf } from '../schema/index.js';
import { entityRef, memoryHandleMap, resolveHandles, withHandles } from './handles.js';

const [a, b, c] = [testId(1), testId(2), testId(3)];

describe('[F3.2] handles of a conversation (Behavior 3a)', () => {
  test('an entity keeps its handle; each kind counts on its own; a handle names only its kind', async () => {
    const map = memoryHandleMap();
    expect(await map.issue('person', a)).toBe('P1');
    expect(await map.issue('person', b)).toBe('P2');
    expect(await map.issue('person', a)).toBe('P1');
    expect(await map.issue('workspace', a)).toBe('W1');
    expect(await map.resolve('person', 'P2')).toBe(b);
    expect(await map.resolve('person', 'P9')).toBeUndefined();
    expect(await map.resolve('item', 'P1')).toBeUndefined();
  });

  test('the refs of a projection become handles, anywhere in it, and nothing else changes', async () => {
    const map = memoryHandleMap();
    const shown = await withHandles(
      {
        people: [
          { h: entityRef('person', a), name: 'حسن', businesses: [entityRef('workspace', c)] },
          { h: entityRef('person', b), name: 'كريم', businesses: [] },
        ],
        // Not a ref: more fields than the two.
        other: { $handle: 'person', id: a, name: 'x' },
        count: 2,
        none: null,
      },
      map,
    );
    expect(shown).toEqual({
      people: [
        { h: 'P1', name: 'حسن', businesses: ['W1'] },
        { h: 'P2', name: 'كريم', businesses: [] },
      ],
      other: { $handle: 'person', id: a, name: 'x' },
      count: 2,
      none: null,
    });
  });

  const input = z.strictObject({
    // Another description keeps it a handle.
    into: handleOf('person').describe('The person that stays'),
    ids: z.array(handleOf('person')),
    workspace_id: handleOf('workspace').nullable(),
    links: z.array(z.strictObject({ workspace_id: handleOf('workspace'), role: z.string() })),
    name: z.string(),
  });

  test('the handles of the arguments are resolved, in arrays, nested objects and nullable fields', async () => {
    const map = memoryHandleMap();
    await map.issue('person', a);
    await map.issue('person', b);
    await map.issue('workspace', c);
    const value = input.parse({
      into: 'P1',
      ids: ['P2'],
      workspace_id: null,
      links: [{ workspace_id: 'W1', role: 'مدير' }],
      // A string that looks like a handle but is no handle field stays as it is.
      name: 'P2',
    });
    expect(await resolveHandles(input, value, map)).toEqual({
      ok: true,
      value: {
        into: a,
        ids: [b],
        workspace_id: null,
        links: [{ workspace_id: c, role: 'مدير' }],
        name: 'P2',
      },
    });
  });

  test('a handle never issued is refused with its path, not its value', async () => {
    const map = memoryHandleMap();
    await map.issue('person', a);
    const value = input.parse({
      into: 'P1',
      ids: ['P1', 'P7'],
      workspace_id: 'W4',
      links: [],
      name: 'x',
    });
    expect(await resolveHandles(input, value, map)).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'unknown_handle',
        fields: ['ids.1', 'workspace_id'],
      }) as unknown,
    });
  });
});
