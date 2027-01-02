// SPDX-License-Identifier: AGPL-3.0-only
// The handle map of agent conversations on Postgres (02-architecture §2.9, E3 F3.2 Behavior 3a, T3.2-20): monotonic
// numbers per conversation and kind, one handle per entity, never reused (also after a purge), safe under concurrent
// tool calls, and invisible to other tenants.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createDatabase, type Database, DatabaseError } from './database.js';
import { issueHandles, lookupHandles } from './handles.js';
import { migrate } from './migrate.js';
import { agent_handles, tenants } from './schema/index.js';

const [A, B] = [testId(1), testId(2)];
const [CONVERSATION, OTHER_CONVERSATION] = [testId(3), testId(4)];
const [TURN_1, TURN_2] = [testId(5), testId(6)];
const [x, y, z] = [testId(7), testId(8), testId(9)];
const clean = { tainted: false };
const inA = { tenantId: A, conversationId: CONVERSATION, turnId: TURN_1 };

let postgres: TestPostgres;
let owner: pg.Client;
let db: NodePgDatabase;
let app: Database;
let ops: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  db = drizzle(owner);
  await db.insert(tenants).values([
    { id: A, name: 'A' },
    { id: B, name: 'B' },
  ]);
  app = createDatabase(urls.appUrl, { max: 4, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await Promise.all([app.close(), ops.close(), owner.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);
beforeEach(async () => {
  await db.delete(agent_handles);
});

const issue = (entities: { kind: 'item' | 'person'; id: string }[], scope = inA, options = clean) =>
  app.withTenant({ tenantId: scope.tenantId }, (tx) => issueHandles(tx, scope, entities, options));

const lookup = (handles: string[], conversationId = CONVERSATION, tenantId = A) =>
  app.withTenant({ tenantId }, (tx) => lookupHandles(tx, conversationId, handles));

describe('[F3.2 Behavior 3a] agent_handles', () => {
  test('numbers count per kind from 1; an entity keeps its handle; a later turn continues the count', async () => {
    const first = await issue([
      { kind: 'item', id: x },
      { kind: 'person', id: x },
      { kind: 'item', id: y },
      { kind: 'item', id: x },
    ]);
    expect(Object.fromEntries(first)).toEqual({
      [`item:${x}`]: 'I1',
      [`person:${x}`]: 'P1',
      [`item:${y}`]: 'I2',
    });
    const later = await issue(
      [
        { kind: 'item', id: z },
        { kind: 'item', id: x },
      ],
      { ...inA, turnId: TURN_2 },
      { tainted: true },
    );
    expect(Object.fromEntries(later)).toEqual({ [`item:${z}`]: 'I3', [`item:${x}`]: 'I1' });
    const rows = await db
      .select({
        handle: agent_handles.handle,
        turn: agent_handles.issued_turn_id,
        tainted: agent_handles.tainted,
      })
      .from(agent_handles)
      .orderBy(agent_handles.handle);
    // The turn and the taint of the first issue stay.
    expect(rows).toEqual([
      { handle: 'I1', turn: TURN_1, tainted: false },
      { handle: 'I2', turn: TURN_1, tainted: false },
      { handle: 'I3', turn: TURN_2, tainted: true },
      { handle: 'P1', turn: TURN_1, tainted: false },
    ]);
  });

  test('a lookup finds only the handles of its conversation, with their kind and taint', async () => {
    await issue([{ kind: 'item', id: x }]);
    await issue([{ kind: 'item', id: y }], { ...inA, conversationId: OTHER_CONVERSATION });
    const found = await lookup(['I1', 'I2', 'P1', 'not a handle']);
    expect(Object.fromEntries(found)).toEqual({ I1: { kind: 'item', id: x, tainted: false } });
    expect(Object.fromEntries(await lookup(['I1'], OTHER_CONVERSATION))).toEqual({
      I1: { kind: 'item', id: y, tainted: false },
    });
  });

  test('another tenant sees none of them, even with the conversation id', async () => {
    await issue([{ kind: 'item', id: x }]);
    expect((await lookup(['I1'], CONVERSATION, B)).size).toBe(0);
  });

  test('concurrent tool calls of one conversation never take the same number', async () => {
    const ids = Array.from({ length: 12 }, (_, at) => testId(100 + at));
    const results = await Promise.all(ids.map((id) => issue([{ kind: 'item', id }])));
    const handles = results.flatMap((map) => [...map.values()]).sort();
    expect(new Set(handles).size).toBe(ids.length);
    expect(handles).toEqual(Array.from({ length: ids.length }, (_, at) => `I${at + 1}`).sort());
  });

  test('a purged entity keeps its handle taken: the next one gets a new number', async () => {
    await issue([
      { kind: 'person', id: x },
      { kind: 'person', id: y },
    ]);
    await ops.withTenant({ tenantId: A }, (tx) =>
      tx.update(agent_handles).set({ entity_id: null }).where(eq(agent_handles.handle, 'P2')),
    );
    expect(Object.fromEntries(await lookup(['P2']))).toEqual({
      P2: { kind: 'person', id: null, tainted: false },
    });
    const next = await issue([
      { kind: 'person', id: z },
      { kind: 'person', id: y },
    ]);
    // The purged entity, if it came back, would get a new handle too: P2 names nothing for ever.
    expect(Object.fromEntries(next)).toEqual({ [`person:${z}`]: 'P3', [`person:${y}`]: 'P4' });
  });

  test.each([
    ['a handle of another kind', 'P1', 'item'],
    ['a number from zero', 'I0', 'item'],
    ['a leading zero', 'I01', 'item'],
    ['seven digits', 'I1234567', 'item'],
    ['a lowercase letter', 'i1', 'item'],
  ] as const)('refuses %s', async (_case, handle, entity_kind) => {
    const error: unknown = await app
      .withTenant({ tenantId: A }, (tx) =>
        tx.insert(agent_handles).values({
          conversation_id: CONVERSATION,
          tenant_id: A,
          handle,
          entity_kind,
          entity_id: x,
          issued_turn_id: TURN_1,
        }),
      )
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error).toMatchObject({ constraint: 'agent_handles_handle_check' });
  });

  test('the application adds handles but never changes or deletes one', async () => {
    await issue([{ kind: 'item', id: x }]);
    // Functions, so each write starts only when its rejection is awaited.
    for (const write of [
      () =>
        app.withTenant({ tenantId: A }, (tx) => tx.update(agent_handles).set({ tainted: true })),
      () => app.withTenant({ tenantId: A }, (tx) => tx.delete(agent_handles)),
    ]) {
      await expect(write()).rejects.toMatchObject({ code: '42501' });
    }
  });
});
