// SPDX-License-Identifier: AGPL-3.0-only
// The people tools through the executor on Postgres (T4.4-09): the search finds a person by an alias and shows the model
// handles, a new person always waits for the D-050 card, an edit writes, a merge waits (bulk) and runs once approved,
// and another tenant's person is not found.
import {
  addPersonAlias,
  type AnyCommand,
  createItem,
  createPerson,
  createWorkspace,
  type Session,
} from '@dawwen/core';
import {
  createDatabase,
  type Database,
  type JobQueue,
  migrate,
  runCommand,
  schema,
  type Transaction,
} from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  executeToolCall,
  type ExecutorDependencies,
  type HandleMap,
  modelResultOf,
  type ToolCallOutcome,
  type TurnContext,
} from './executor/index.js';
import { memoryHandleMap } from './testing.js';
import { TOOLS } from './registry.js';
import type { PreviewLocale } from './schema/index.js';

const { item_people, people, tenants, users } = schema;

const [A, B] = [testId(1), testId(2)];
const session: Session = { tenantId: A, userId: testId(11) };
const other: Session = { tenantId: B, userId: testId(12) };
const now = new Date('2027-01-02T09:00:00.000Z');
const conversationId = testId(21);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let count = 1000;
const newId = () => testId(count++);

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let deps: ExecutorDependencies;
const office = { [A]: '', [B]: '' };

/** The queue of the jobs a command sends in its transaction (a merge tells F3.6 of the interactions it moves). */
const jobs: JobQueue = { send: () => Promise.resolve() };

const preview = (locale: PreviewLocale) => ({
  locale,
  t: (key: string, values?: Readonly<Record<string, unknown>>) =>
    `${locale}:${key}${values ? JSON.stringify(values) : ''}`,
});

const asOwner = (tx: Transaction, command: AnyCommand, args: unknown, scope = session) =>
  runCommand(tx, command, args, {
    session: scope,
    origin: { source: 'ui', actor: { kind: 'user', user_id: scope.userId } },
    now,
    newId,
    jobs,
  });

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const { tenantId, userId } of [session, other]) {
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    const all = drizzle(owner);
    await all.insert(tenants).values({ id: tenantId, name: 'x' });
    await all.insert(users).values({
      id: userId,
      tenant_id: tenantId,
      locale: 'ar',
      timezone: 'Africa/Cairo',
      email: 'a@example.com',
      display_name: 'x',
      role: 'owner',
    });
  }
  db = createDatabase(appUrl, { max: 6, onError: () => undefined });
  deps = { db, tools: TOOLS, now: () => now, newId, preview, jobs };
  for (const scope of [session, other]) {
    const id = newId();
    await db.withTenant(scope, (tx) =>
      asOwner(tx, createWorkspace, { id, name: `مكتب ${id}`, sort_key: 'a0' }, scope),
    );
    office[scope.tenantId] = id;
  }
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** A person the owner added, with other names, in the office of the scope. */
async function personOf(name: string, aliases: readonly string[] = [], scope = session) {
  const id = newId();
  await db.withTenant(scope, async (tx) => {
    await asOwner(
      tx,
      createPerson,
      {
        id,
        display_name: name,
        relationship: 'supplier',
        phone_e164: '+201012345678',
        workspaces: [{ workspace_id: office[scope.tenantId] }],
      },
      scope,
    );
    for (const alias of aliases) await asOwner(tx, addPersonAlias, { id, alias }, scope);
  });
  return id;
}

const personRow = (id: string, scope = session) =>
  db.withTenant(scope, async (tx) => {
    const [row] = await tx.select().from(people).where(eq(people.id, id));
    return row;
  });

const turnOf = (handles: HandleMap, patch: Partial<TurnContext> = {}): TurnContext => ({
  session,
  turnId: newId(),
  channel: 'app',
  tainted: false,
  allowed: new Set(TOOLS.names),
  externalRequested: false,
  workspaceId: null,
  approval: null,
  handles,
  ...patch,
});

const callOf = (name: string, args: unknown, position = { messageId: newId(), index: 0 }) => ({
  name,
  args,
  conversationId,
  ...position,
});

const executed = (outcome: ToolCallOutcome) => {
  if (outcome.status !== 'executed') throw new Error(`not executed: ${JSON.stringify(outcome)}`);
  return outcome;
};

const held = (outcome: ToolCallOutcome) => {
  if (outcome.status !== 'awaiting_confirmation') {
    throw new Error(`not held: ${JSON.stringify(outcome)}`);
  }
  return outcome;
};

const approvalOf = (outcome: ToolCallOutcome) => {
  const { escalations, lockedFields } = held(outcome);
  return { escalations, lockedFields };
};

interface Found {
  people: { h: string; name: string; businesses: string[]; matched?: string }[];
}

/** Searches as the model would, in the conversation of `handles`. */
async function search(handles: HandleMap, query: string, scope = session) {
  const outcome = executed(
    await executeToolCall(
      callOf('people__search', { query, workspace_id: null }),
      turnOf(handles, { session: scope }),
      deps,
    ),
  );
  return outcome.result as unknown as Found;
}

describe('[T4.4-09] people.search and people.get through the executor', () => {
  test('finds a person by an alias and a Franco spelling, and the model reads handles, never ids', async () => {
    const id = await personOf('حسن عبد الله', ['الواد حسن']);
    const handles = memoryHandleMap();
    const byAlias = await search(handles, 'الواد حسن');
    expect(byAlias.people[0]).toMatchObject({ h: 'P1', name: 'حسن عبد الله', businesses: ['W1'] });
    expect(await handles.resolve('person', 'P1')).toBe(id);
    // The same person keeps the handle.
    expect((await search(handles, '7asan'))?.people[0]).toMatchObject({ h: 'P1' });

    const read = executed(
      await executeToolCall(callOf('people__get', { person_id: 'P1' }), turnOf(handles), deps),
    );
    expect(read.result).toMatchObject({
      h: 'P1',
      name: 'حسن عبد الله',
      other_names: ['الواد حسن'],
      businesses: [{ workspace: 'W1', role_title: null }],
      has_phone: true,
    });
    const model = JSON.stringify(modelResultOf(read));
    expect(model).not.toMatch(UUID);
    expect(model).not.toContain('+20');
  });

  test('a handle the conversation never gave is refused, and nothing runs', async () => {
    const outcome = await executeToolCall(
      callOf('people__get', { person_id: 'P77' }),
      turnOf(memoryHandleMap()),
      deps,
    );
    expect(outcome).toMatchObject({
      status: 'rejected',
      error: { code: 'unknown_handle', fields: ['person_id'] },
    });
  });
});

describe('[T4.4-09] people.create: always the D-050 card', () => {
  test('a new person waits for the owner with the similar people, and is made once approved', async () => {
    const similar = await personOf('كريم الألوميتال', ['كيمو']);
    const handles = memoryHandleMap();
    const workspace = await handles.issue('workspace', office[A] ?? '');
    const call = callOf('people__create', {
      display_name: 'كريم',
      name_alt: null,
      relationship: 'supplier',
      workspaces: [{ workspace_id: workspace, role_title: 'مورد' }],
      notes: null,
    });
    // The owner asked for it, in a clean turn: still a card.
    const card = held(await executeToolCall(call, turnOf(handles), deps));
    expect(card).toMatchObject({
      toolName: 'people.create',
      risk: 'write',
      escalations: ['new_person'],
      preview: { ar: 'ar:tools.people.create{"name":"كريم"}' },
      card: {
        kind: 'create_or_merge',
        name: 'كريم',
        similar: [{ person_id: similar, display_name: 'كريم الألوميتال', match: 'prefix' }],
      },
    });
    expect((card.card as { similar: unknown[] }).similar.length).toBeLessThanOrEqual(3);
    expect(modelResultOf(card)).toMatchObject({ status: 'awaiting_confirmation' });
    const before = await db.withTenant(session, (tx) =>
      tx.select().from(people).where(eq(people.display_name, 'كريم')),
    );
    expect(before).toEqual([]);

    const made = executed(
      await executeToolCall(call, turnOf(handles, { approval: approvalOf(card) }), deps),
    );
    const handle = (made.result as { created: string }).created;
    expect(handle).toMatch(/^P\d+$/);
    const id = (await handles.resolve('person', handle)) ?? '';
    expect(await personRow(id)).toMatchObject({
      display_name: 'كريم',
      relationship: 'supplier',
      created_by: { kind: 'agent' },
    });
  });

  test('the card lists at most three similar people, the closest first', async () => {
    for (const name of ['سامي', 'سامح', 'سام', 'سامية']) await personOf(name);
    const card = held(
      await executeToolCall(
        callOf('people__create', {
          display_name: 'سام',
          name_alt: null,
          relationship: 'other',
          workspaces: [],
          notes: null,
        }),
        turnOf(memoryHandleMap()),
        deps,
      ),
    );
    const similar = (card.card as { similar: { display_name: string; match: string }[] }).similar;
    expect(similar).toHaveLength(3);
    expect(similar[0]).toMatchObject({ display_name: 'سام', match: 'exact' });
  });
});

describe('[T4.4-09] people.update', () => {
  test('writes the fields given and keeps the rest', async () => {
    const id = await personOf('محمود');
    const handles = memoryHandleMap();
    const h = await handles.issue('person', id);
    const outcome = executed(
      await executeToolCall(
        callOf('people__update', {
          person_id: h,
          display_name: 'محمود سعيد',
          name_alt: null,
          relationship: 'client',
          notes: null,
        }),
        turnOf(handles),
        deps,
      ),
    );
    expect(outcome.result).toEqual({ updated: h, fields: ['display_name', 'relationship'] });
    expect(outcome.actionGroupId).toBeDefined();
    expect(await personRow(id)).toMatchObject({
      display_name: 'محمود سعيد',
      relationship: 'client',
      phone_e164: '+201012345678',
    });
  });

  test('waits for the owner in a tainted turn, and a deleted person is not found', async () => {
    const id = await personOf('شريف');
    const handles = memoryHandleMap();
    const h = await handles.issue('person', id);
    const args = {
      person_id: h,
      display_name: null,
      name_alt: null,
      relationship: 'family',
      notes: null,
    };
    expect(
      await executeToolCall(
        callOf('people__update', args),
        turnOf(handles, { tainted: true }),
        deps,
      ),
    ).toMatchObject({ status: 'awaiting_confirmation', escalations: ['tainted'] });
    expect(await personRow(id)).toMatchObject({ relationship: 'supplier' });

    await db.withTenant(session, (tx) =>
      tx.update(people).set({ deleted_at: now }).where(eq(people.id, id)),
    );
    expect(
      await executeToolCall(callOf('people__update', args), turnOf(handles), deps),
    ).toMatchObject({ status: 'failed', error: { code: 'not_found' } });
  });
});

describe('[T4.4-09] people.merge', () => {
  test('is held as bulk, changes nothing, and runs once approved', async () => {
    const [stays, goes] = [await personOf('علي'), await personOf('أبو علي')];
    const item = newId();
    await db.withTenant(session, (tx) =>
      asOwner(tx, createItem, {
        id: item,
        workspace_id: office[A],
        type: 'note',
        title: 'حساب أبو علي',
        person_ids: [goes],
      }),
    );
    const handles = memoryHandleMap();
    const [into, dup] = [await handles.issue('person', stays), await handles.issue('person', goes)];
    const call = callOf('people__merge', { into_id: into, person_ids: [dup] });

    const card = held(await executeToolCall(call, turnOf(handles), deps));
    expect(card).toMatchObject({
      risk: 'bulk',
      preview: { en: 'en:tools.people.merge{"count":1}' },
      card: null,
    });
    expect(card.escalations).toContain('bulk');
    expect(await personRow(goes)).toMatchObject({ deleted_at: null });

    const merged = executed(
      await executeToolCall(call, turnOf(handles, { approval: approvalOf(card) }), deps),
    );
    expect(merged.result).toEqual({ into, merged: 1 });
    expect((await personRow(goes))?.deleted_at).not.toBeNull();
    const links = await db.withTenant(session, (tx) =>
      tx.select().from(item_people).where(eq(item_people.item_id, item)),
    );
    expect(links.filter((link) => link.deleted_at === null).map((link) => link.person_id)).toEqual([
      stays,
    ]);
    // Replayed, it runs no more.
    const again = executed(
      await executeToolCall(call, turnOf(handles, { approval: approvalOf(card) }), deps),
    );
    expect(again).toMatchObject({ replayed: true, actionGroupId: merged.actionGroupId });
  });
});

describe('[T4.4-09] the walls of the tenant', () => {
  test('a person of another tenant is not found, to read, edit or merge, and nothing changes', async () => {
    const theirs = await personOf('جار', [], other);
    const mine = await personOf('صاحبي');
    const handles = memoryHandleMap();
    // A handle to another tenant's row, as a map that leaked would give it.
    const [h, m] = [await handles.issue('person', theirs), await handles.issue('person', mine)];
    const read = executed(
      await executeToolCall(callOf('people__get', { person_id: h }), turnOf(handles), deps),
    );
    expect(read.result).toEqual({ found: false });
    expect((await search(handles, 'جار')).people).toEqual([]);

    expect(
      await executeToolCall(
        callOf('people__update', {
          person_id: h,
          display_name: 'مسروق',
          name_alt: null,
          relationship: null,
          notes: null,
        }),
        turnOf(handles),
        deps,
      ),
    ).toMatchObject({ status: 'failed', error: { code: 'not_found' } });

    // The dry run of the merge finds no such person, so there is no card to show either.
    expect(
      await executeToolCall(
        callOf('people__merge', { into_id: m, person_ids: [h] }),
        turnOf(handles),
        deps,
      ),
    ).toMatchObject({ status: 'failed', error: { code: 'not_found', fields: ['ids'] } });
    expect(await personRow(theirs, other)).toMatchObject({ display_name: 'جار', deleted_at: null });
  });
});
