// SPDX-License-Identifier: AGPL-3.0-only
import type { Transaction } from '@dawwen/db';
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { handleOf } from '../schema/index.js';
import { entityRef, malformedHandlePaths, resolveHandles, withHandles } from './handles.js';
import { memoryHandleMap } from '../testing.js';

const [a, b, c] = [testId(1), testId(2), testId(3)];
/** The map in memory reads no transaction. */
const tx = undefined as unknown as Transaction;
const clean = { tainted: false };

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

  test('the taint of a handle is the one of its first issue', async () => {
    const map = memoryHandleMap();
    await map.issue('person', a, { tainted: true });
    await map.issue('person', a, { tainted: false });
    await map.issue('person', b, { tainted: false });
    await map.issue('person', b, { tainted: true });
    const issued = await map.lookup(tx, ['P1', 'P2', 'P3']);
    expect(Object.fromEntries(issued)).toEqual({
      P1: { kind: 'person', id: a, tainted: true },
      P2: { kind: 'person', id: b, tainted: false },
    });
  });

  test('the refs of a projection become handles, anywhere in it, and nothing else changes', async () => {
    const map = memoryHandleMap();
    const shown = await withHandles(
      {
        people: [
          { h: entityRef('person', a), name: 'حسن', businesses: [entityRef('workspace', c)] },
          { h: entityRef('person', b), name: 'كريم', businesses: [entityRef('workspace', c)] },
        ],
        // Not a ref: more fields than the two.
        other: { $handle: 'person', id: a, name: 'x' },
        count: 2,
        none: null,
      },
      map,
      tx,
      clean,
    );
    expect(shown.value).toEqual({
      people: [
        { h: 'P1', name: 'حسن', businesses: ['W1'] },
        { h: 'P2', name: 'كريم', businesses: ['W1'] },
      ],
      other: { $handle: 'person', id: a, name: 'x' },
      count: 2,
      none: null,
    });
    // The `ui` of the event: each entity once, in the order shown.
    expect(shown.entities).toEqual([
      { handle: 'P1', kind: 'person', id: a },
      { handle: 'W1', kind: 'workspace', id: c },
      { handle: 'P2', kind: 'person', id: b },
    ]);
  });

  test('a tainted result issues tainted handles, and an entity shown before keeps its flag', async () => {
    const map = memoryHandleMap();
    await withHandles({ h: entityRef('person', a) }, map, tx, clean);
    await withHandles([entityRef('person', a), entityRef('person', b)], map, tx, { tainted: true });
    expect(Object.fromEntries(await map.lookup(tx, ['P1', 'P2']))).toMatchObject({
      P1: { tainted: false },
      P2: { tainted: true },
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
      ids: ['P2', 'P1'],
      workspace_id: null,
      links: [{ workspace_id: 'W1', role: 'مدير' }],
      // A string that looks like a handle but is no handle field stays as it is.
      name: 'P2',
    });
    expect(await resolveHandles(input, value, map, tx)).toEqual({
      ok: true,
      value: {
        into: a,
        ids: [b, a],
        workspace_id: null,
        links: [{ workspace_id: c, role: 'مدير' }],
        name: 'P2',
      },
      entities: [
        { handle: 'P1', kind: 'person', id: a },
        { handle: 'P2', kind: 'person', id: b },
        { handle: 'W1', kind: 'workspace', id: c },
      ],
      tainted: false,
    });
  });

  test('arguments that name a tainted handle say so', async () => {
    const map = memoryHandleMap();
    await map.issue('person', a);
    await map.issue('person', b, { tainted: true });
    const value = input.parse({
      into: 'P1',
      ids: ['P2'],
      workspace_id: null,
      links: [],
      name: 'x',
    });
    expect(await resolveHandles(input, value, map, tx)).toMatchObject({ ok: true, tainted: true });
  });

  test('a well-formed handle never issued is a hallucinated_ref, refused with its path, not its value', async () => {
    const map = memoryHandleMap();
    await map.issue('person', a);
    const value = input.parse({
      into: 'P1',
      ids: ['P1', 'P7'],
      workspace_id: 'W4',
      links: [],
      name: 'x',
    });
    expect(await resolveHandles(input, value, map, tx)).toEqual({
      ok: false,
      rejection: 'hallucinated_ref',
      error: expect.objectContaining({
        code: 'unknown_handle',
        fields: ['ids.1', 'workspace_id'],
      }) as unknown,
    });
  });

  test('a handle whose entity was purged names nothing: not found, not a hallucination', async () => {
    const map = memoryHandleMap();
    await map.issue('person', a);
    const gone = {
      ...map,
      lookup: () =>
        Promise.resolve(new Map([['P1', { kind: 'person' as const, id: null, tainted: false }]])),
    };
    const value = input.parse({ into: 'P1', ids: [], workspace_id: null, links: [], name: 'x' });
    expect(await resolveHandles(input, value, gone, tx)).toMatchObject({
      ok: false,
      rejection: null,
      error: { code: 'not_found', fields: ['into'] },
    });
  });

  test('the failed paths of a parse that are entity arguments are malformed ids', () => {
    const parsed = input.safeParse({
      into: 'a3f1c2d4-0000-4000-8000-000000000001',
      ids: ['P1', 'حسن'],
      workspace_id: 'P2',
      links: [{ workspace_id: 'W1', role: 3 }],
      name: 4,
    });
    expect(parsed.success).toBe(false);
    expect(malformedHandlePaths(input, parsed.error?.issues ?? [])).toEqual([
      'into',
      'ids.1',
      'workspace_id',
    ]);
  });
});
