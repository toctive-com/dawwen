// SPDX-License-Identifier: AGPL-3.0-only
// Handles through the executor on Postgres (E3 F3.2 Behavior 3a, F3.2-AC9, T3.2-20): with no map given, the executor uses
// `agent_handles` of the call's conversation, so a handle issued in one turn resolves in a later one (the history window)
// without anything held in memory; a call that names no issued handle is refused and counted by why; a handle first
// shown in a tainted result makes a write ask the owner; and the SSE events carry the handle form and the ids apart.
import { type AnyCommand, createPerson, createWorkspace, type Session } from '@dawwen/core';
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
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { TOOLS } from '../registry.js';
import type { PreviewLocale } from '../schema/index.js';
import { toolEventsOf } from './events.js';
import {
  type ExecutedToolCall,
  executeToolCall,
  type ExecutorDependencies,
  type TurnContext,
} from './execute.js';
import { modelResultOf } from './outcome.js';

const { agent_handles, people, tenants, users } = schema;

const [A, B] = [testId(1), testId(2)];
const session: Session = { tenantId: A, userId: testId(11) };
const other: Session = { tenantId: B, userId: testId(12) };
const now = new Date('2027-01-02T09:00:00.000Z');
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let count = 1000;
const newId = () => testId(count++);

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let deps: ExecutorDependencies;
const office = { [A]: '', [B]: '' };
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
  const all = drizzle(owner);
  for (const { tenantId, userId } of [session, other]) {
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

async function personOf(name: string, scope = session) {
  const id = newId();
  await db.withTenant(scope, (tx) =>
    asOwner(
      tx,
      createPerson,
      {
        id,
        display_name: name,
        relationship: 'supplier',
        phone_e164: null,
        workspaces: [{ workspace_id: office[scope.tenantId] }],
      },
      scope,
    ),
  );
  return id;
}

/** A conversation: each `turn()` is a new turn of it, with no map in memory (the server's case). */
function conversation(scope = session) {
  const conversationId = newId();
  const turn = (patch: Partial<TurnContext> = {}): TurnContext => ({
    session: scope,
    turnId: newId(),
    channel: 'app',
    tainted: false,
    allowed: new Set(TOOLS.names),
    externalRequested: false,
    workspaceId: null,
    approval: null,
    ...patch,
  });
  const call = (name: string, args: unknown) => ({
    name,
    args,
    conversationId,
    messageId: newId(),
    index: 0,
  });
  const run = (name: string, args: unknown, patch: Partial<TurnContext> = {}) =>
    executeToolCall(call(name, args), turn(patch), deps);
  return { conversationId, call, turn, run };
}

const search = (query: string) => ({ query, workspace_id: null });
const update = (person_id: string) => ({
  person_id,
  display_name: null,
  name_alt: null,
  relationship: 'client',
  notes: null,
});

const resultOf = (outcome: ExecutedToolCall) => {
  if (outcome.status !== 'executed') throw new Error(`not executed: ${JSON.stringify(outcome)}`);
  return outcome.result as { people?: { h: string; name: string }[]; h?: string };
};

const rowsOf = (conversationId: string) =>
  db.withTenant(session, (tx) =>
    tx
      .select({
        handle: agent_handles.handle,
        kind: agent_handles.entity_kind,
        id: agent_handles.entity_id,
        turn: agent_handles.issued_turn_id,
        tainted: agent_handles.tainted,
      })
      .from(agent_handles)
      .where(eq(agent_handles.conversation_id, conversationId))
      .orderBy(asc(agent_handles.handle)),
  );

/** The handle of an entity in a conversation. */
const handleIn = async (conversationId: string, id: string) =>
  (await rowsOf(conversationId)).find((row) => row.id === id)?.handle ?? '';

const relationshipOf = async (id: string) =>
  (await db.withTenant(session, (tx) => tx.select().from(people).where(eq(people.id, id))))[0]
    ?.relationship;

describe('[F3.2-AC9] handles live in agent_handles', () => {
  test('a handle issued in an earlier turn resolves in a later one, to the same entity', async () => {
    const hassan = await personOf('حسن الحداد');
    const chat = conversation();
    const listing = chat.turn();
    const found = await executeToolCall(
      chat.call('people__search', search('حسن الحداد')),
      listing,
      deps,
    );
    expect(resultOf(found).people?.[0]).toMatchObject({ h: 'P1', businesses: ['W1'] });
    expect(await rowsOf(chat.conversationId)).toEqual([
      { handle: 'P1', kind: 'person', id: hassan, turn: listing.turnId, tainted: false },
      { handle: 'W1', kind: 'workspace', id: office[A], turn: listing.turnId, tainted: false },
    ]);

    // Two turns later, on any replica: the handle still names Hassan.
    await chat.run('people__search', search('أي حد تاني'));
    const changed = await chat.run('people__update', update('P1'));
    expect(changed).toMatchObject({ status: 'executed', input: { person_id: hassan } });
    expect(await relationshipOf(hassan)).toBe('client');
  });

  test('the same person listed twice keeps the handle, and no handle is given to another', async () => {
    const [first, second] = [await personOf('منير الأول'), await personOf('منير التاني')];
    const chat = conversation();
    const shown = async () =>
      (resultOf(await chat.run('people__search', search('منير'))).people ?? [])
        .map(({ h, name }) => `${h} ${name}`)
        .sort();
    const once = await shown();
    expect(await shown()).toEqual(once);
    const [h1, h2] = [
      await handleIn(chat.conversationId, first),
      await handleIn(chat.conversationId, second),
    ];
    expect(once).toEqual(expect.arrayContaining([`${h1} منير الأول`, `${h2} منير التاني`]));
    expect(h1).not.toBe(h2);
    const rows = await rowsOf(chat.conversationId);
    expect(new Set(rows.map(({ id }) => id)).size).toBe(rows.length);
    // Another conversation counts on its own.
    const fresh = conversation();
    await fresh.run('people__search', search('منير التاني'));
    expect((await rowsOf(fresh.conversationId)).map(({ handle }) => handle)).toContain('P1');
  });

  test('the model-facing result has no UUID; the SSE events carry the ids apart, for this event only', async () => {
    const karim = await personOf('كريم السباك');
    const chat = conversation();
    await chat.run('people__search', search('كريم السباك'));
    const args = { person_id: 'P1' };
    const call = chat.call('people__get', args);
    const outcome = await executeToolCall(call, chat.turn(), deps);
    expect(JSON.stringify(modelResultOf(outcome))).not.toMatch(UUID);
    const events = toolEventsOf(call, outcome);
    expect(events.call).toEqual({
      type: 'tool.call',
      tool_call_id: outcome.toolCallId,
      name: 'people.get',
      risk: 'read',
      args,
      ui: {
        args: { person_id: karim },
        entities: [{ handle: 'P1', kind: 'person', id: karim }],
      },
    });
    expect(events.result).toMatchObject({
      type: 'tool.result',
      status: 'executed',
      result: { ok: true, result: { h: 'P1' } },
      ui: {
        entities: [
          { handle: 'P1', kind: 'person', id: karim },
          { handle: 'W1', kind: 'workspace', id: office[A] },
        ],
      },
    });
    expect(JSON.stringify([events.call.args, events.result.result])).not.toMatch(UUID);
  });
});

describe('[F3.2-AC9] the rejection table: nothing runs, and the trace says why', () => {
  test.each([
    ['a raw UUID', testId(999), 'malformed_id'],
    ['a title', 'سمير النجار', 'malformed_id'],
    ['a handle of the wrong kind', 'W1', 'malformed_id'],
    ['a number from zero', 'P0', 'malformed_id'],
    ['a leading zero', 'P01', 'malformed_id'],
    ['a handle never issued', 'P99', 'hallucinated_ref'],
    ['a handle of another conversation', 'P1', 'hallucinated_ref'],
  ] as const)('%s', async (_case, handle, rejection) => {
    const samir = await personOf('سمير النجار');
    // Samir has a handle in another conversation only.
    const elsewhere = conversation();
    await elsewhere.run('people__search', search('سمير النجار'));
    expect(await handleIn(elsewhere.conversationId, samir)).toMatch(/^P\d+$/);

    const chat = conversation();
    const outcome = await chat.run('people__update', update(handle));
    expect(outcome).toMatchObject({
      status: 'rejected',
      error: { code: 'unknown_handle', fields: ['person_id'] },
      handles: { rejection, idBearing: true, args: [] },
    });
    expect(JSON.stringify(modelResultOf(outcome))).toMatch(/hint/);
    expect(await relationshipOf(samir)).toBe('supplier');
  });

  test('another field wrong besides the handle keeps invalid_args, with the handle hint', async () => {
    const chat = conversation();
    const outcome = await chat.run('people__update', { ...update('حسن'), relationship: 'boss' });
    expect(outcome).toMatchObject({
      status: 'rejected',
      error: { code: 'invalid_args' },
      handles: { rejection: 'malformed_id' },
    });
    if (outcome.status !== 'rejected') return;
    expect(outcome.error.hint).toMatch(/handle/);
  });

  test('the dashboard counts each call with entity arguments once, by how its handles fared', async () => {
    const counted: string[] = [];
    const counting = { ...deps, countEntityArgs: (code: string) => counted.push(code) };
    const person = await personOf('عادل العداد');
    const chat = conversation();
    const run = (name: string, args: unknown) =>
      executeToolCall(chat.call(name, args), chat.turn(), counting);
    await run('people__search', search('عادل العداد'));
    const h = await handleIn(chat.conversationId, person);
    await run('people__get', { person_id: h });
    await run('people__get', { person_id: 'P404' });
    await run('people__get', { person_id: person });
    expect(counted).toEqual(['resolved', 'hallucinated_ref', 'malformed_id']);
  });

  test('a call without entity arguments is not counted', async () => {
    const outcome = await conversation().run('people__search', search('لا أحد'));
    expect(outcome.handles).toEqual({ args: [], result: [], rejection: null, idBearing: false });
  });

  test("another tenant's conversation id gives nothing", async () => {
    await personOf('ياسر');
    const chat = conversation();
    await chat.run('people__search', search('ياسر'));
    const outcome = await executeToolCall(
      chat.call('people__get', { person_id: 'P1' }),
      chat.turn({ session: other }),
      deps,
    );
    expect(outcome).toMatchObject({
      status: 'rejected',
      handles: { rejection: 'hallucinated_ref' },
    });
  });
});

describe('[F3.2-AC9] taint of a handle', () => {
  test('a handle first shown in a tainted result makes a later write ask the owner; a read still runs', async () => {
    const stranger = await personOf('نادر من الرسالة');
    const chat = conversation();
    await chat.run('people__search', search('نادر من الرسالة'), { tainted: true });
    const h = await handleIn(chat.conversationId, stranger);
    expect((await rowsOf(chat.conversationId)).find((row) => row.handle === h)).toMatchObject({
      tainted: true,
    });

    // A clean turn later: the read runs, the write waits.
    expect(await chat.run('people__get', { person_id: h })).toMatchObject({ status: 'executed' });
    const write = await chat.run('people__update', update(h));
    expect(write).toMatchObject({ status: 'awaiting_confirmation', escalations: ['tainted'] });
    expect(await relationshipOf(stranger)).toBe('supplier');
  });

  test('a handle first shown in a clean result stays clean when a tainted result shows it again', async () => {
    const known = await personOf('مازن المعروف');
    const chat = conversation();
    await chat.run('people__search', search('مازن المعروف'));
    await chat.run('people__search', search('مازن المعروف'), { tainted: true });
    const h = await handleIn(chat.conversationId, known);
    expect((await rowsOf(chat.conversationId)).find((row) => row.handle === h)).toMatchObject({
      tainted: false,
    });
    expect(await chat.run('people__update', update(h))).toMatchObject({ status: 'executed' });
    expect(await relationshipOf(known)).toBe('client');
  });
});
