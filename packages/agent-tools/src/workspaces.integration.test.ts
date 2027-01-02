// SPDX-License-Identifier: AGPL-3.0-only
// The workspace tools through the executor on Postgres (T4.4-09 pattern, T4.1-09): the list and the switch show the
// model handles and write nothing; the switch hands the device a `set_scope` directive with the real id; close names
// are choices with chips; an archived business is an offer, and `workspaces.unarchive` brings it back in one action
// group; another tenant's business is not found.
import {
  type AnyCommand,
  archiveWorkspace,
  clientActionSchema,
  createWorkspace,
  type Session,
  workspaceSwitchUiSchema,
} from '@dawwen/core';
import {
  createDatabase,
  type Database,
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
  memoryHandleMap,
  modelResultOf,
  type ToolCallOutcome,
  type TurnContext,
} from './executor/index.js';
import { TOOLS } from './registry.js';
import type { PreviewLocale } from './schema/index.js';

const { action_groups, tenants, users, workspaces } = schema;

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
const ids = { restaurant: '', nour: '', zamalek: '', agency: '', foreign: '' };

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
  });

async function workspaceOf(name: string, sortKey: string, patch = {}, scope = session) {
  const id = newId();
  await db.withTenant(scope, (tx) =>
    asOwner(tx, createWorkspace, { id, name, sort_key: sortKey, ...patch }, scope),
  );
  return id;
}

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
  deps = { db, tools: TOOLS, now: () => now, newId, preview };
  ids.restaurant = await workspaceOf('المطعم', 'a1', { name_alt: 'Zayed Kitchen' });
  ids.nour = await workspaceOf('كافيه النور', 'a2');
  ids.zamalek = await workspaceOf('كافيه الزمالك', 'a3');
  ids.agency = await workspaceOf('الوكالة', 'a4');
  await db.withTenant(session, (tx) => asOwner(tx, archiveWorkspace, { id: ids.agency }));
  ids.foreign = await workspaceOf('المصنع', 'a1', {}, other);
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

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

const callOf = (name: string, args: unknown) => ({
  name,
  args,
  conversationId,
  messageId: newId(),
  index: 0,
});

const executed = (outcome: ToolCallOutcome) => {
  if (outcome.status !== 'executed') throw new Error(`not executed: ${JSON.stringify(outcome)}`);
  return outcome;
};

const switchCall = (args: { name?: string; workspace_id?: string; portfolio?: boolean }) =>
  callOf('workspaces__switch', {
    name: args.name ?? null,
    workspace_id: args.workspace_id ?? null,
    portfolio: args.portfolio ?? false,
  });

const groupCount = () =>
  db.withTenant(session, async (tx) => (await tx.select().from(action_groups)).length);

describe('[T4.1-09] workspaces.list and workspaces.switch through the executor', () => {
  test('the list names businesses by handles in the owner’s order, the active one too', async () => {
    const handles = memoryHandleMap();
    const listed = executed(
      await executeToolCall(
        callOf('workspaces__list', { include_archived: false }),
        turnOf(handles, { workspaceId: ids.nour }),
        deps,
      ),
    );
    const result = listed.result as { workspaces: { h: string; name: string }[]; active: string };
    const names = result.workspaces.map(({ name }) => name);
    expect(names.indexOf('المطعم')).toBeLessThan(names.indexOf('كافيه النور'));
    expect(names).not.toContain('الوكالة');
    expect(names).not.toContain('المصنع');
    const nour = result.workspaces.find(({ name }) => name === 'كافيه النور');
    expect(result.active).toBe(nour?.h);
    expect(await handles.resolve('workspace', result.active)).toBe(ids.nour);
    expect(JSON.stringify(modelResultOf(listed))).not.toMatch(UUID);
    expect(listed).toMatchObject({ clientAction: null, ui: null, actionGroupId: undefined });
  });

  test('a switch by name hands the device set_scope with the real id, and writes nothing', async () => {
    const before = await groupCount();
    const handles = memoryHandleMap();
    const outcome = executed(
      await executeToolCall(switchCall({ name: 'zayed kitchen' }), turnOf(handles), deps),
    );
    expect(outcome.clientAction).toEqual({
      type: 'set_scope',
      scope: { kind: 'workspace', id: ids.restaurant },
    });
    expect(clientActionSchema.safeParse(outcome.clientAction).success).toBe(true);
    // The model reads the same directive with the handle.
    expect(outcome.result).toEqual({
      status: 'switched',
      scope: { workspace: 'W1', name: 'المطعم' },
      client_action: { type: 'set_scope', scope: { kind: 'workspace', id: 'W1' } },
    });
    expect(await handles.resolve('workspace', 'W1')).toBe(ids.restaurant);
    expect(JSON.stringify(modelResultOf(outcome))).not.toMatch(UUID);
    expect(outcome.actionGroupId).toBeUndefined();
    expect(await groupCount()).toBe(before);

    const portfolio = executed(
      await executeToolCall(switchCall({ portfolio: true }), turnOf(handles), deps),
    );
    expect(portfolio.clientAction).toEqual({ type: 'set_scope', scope: { kind: 'portfolio' } });
  });

  test('close names are choices with chips; the handle the owner chose switches', async () => {
    const handles = memoryHandleMap();
    const asked = executed(
      await executeToolCall(switchCall({ name: 'كافيه' }), turnOf(handles), deps),
    );
    expect(asked.clientAction).toBeNull();
    const { choices } = asked.result as { choices: { h: string; name: string }[] };
    expect(choices.map(({ name }) => name).sort()).toEqual(['كافيه الزمالك', 'كافيه النور']);
    expect(workspaceSwitchUiSchema.safeParse(asked.ui).success).toBe(true);
    const chips = asked.ui as { kind: string; choices: { workspace_id: string; name: string }[] };
    expect(chips.kind).toBe('choices');
    expect(chips.choices.map(({ workspace_id, name }) => `${name}:${workspace_id}`).sort()).toEqual(
      [`كافيه الزمالك:${ids.zamalek}`, `كافيه النور:${ids.nour}`].sort(),
    );
    expect(JSON.stringify(modelResultOf(asked))).not.toMatch(UUID);

    const zamalek = choices.find(({ name }) => name === 'كافيه الزمالك');
    const chosen = executed(
      await executeToolCall(switchCall({ workspace_id: zamalek?.h ?? '' }), turnOf(handles), deps),
    );
    expect(chosen.clientAction).toEqual({
      type: 'set_scope',
      scope: { kind: 'workspace', id: ids.zamalek },
    });
  });

  test('an archived business is an offer; unarchive brings it back in one group, then it switches', async () => {
    const handles = memoryHandleMap();
    const offered = executed(
      await executeToolCall(switchCall({ name: 'الوكالة' }), turnOf(handles), deps),
    );
    expect(offered.clientAction).toBeNull();
    expect(offered.result).toMatchObject({
      status: 'archived',
      offer: 'unarchive',
      workspace: { h: 'W1', name: 'الوكالة', archived: true },
    });
    expect(offered.ui).toMatchObject({
      kind: 'unarchive_offer',
      workspace: { workspace_id: ids.agency },
    });

    const unarchived = executed(
      await executeToolCall(
        callOf('workspaces__unarchive', { workspace_id: 'W1' }),
        turnOf(handles),
        deps,
      ),
    );
    expect(unarchived.risk).toBe('write');
    expect(unarchived.result).toEqual({ unarchived: 'W1' });
    expect(unarchived.actionGroupId).toBeDefined();
    const row = await db.withTenant(session, async (tx) => {
      const [found] = await tx.select().from(workspaces).where(eq(workspaces.id, ids.agency));
      return found;
    });
    expect(row?.archived_at).toBeNull();

    const switched = executed(
      await executeToolCall(switchCall({ workspace_id: 'W1' }), turnOf(handles), deps),
    );
    expect(switched.clientAction).toEqual({
      type: 'set_scope',
      scope: { kind: 'workspace', id: ids.agency },
    });
  });

  test('another tenant’s business is not found by name, nor by a handle given in its own conversation', async () => {
    const handles = memoryHandleMap();
    const byName = executed(
      await executeToolCall(switchCall({ name: 'المصنع' }), turnOf(handles), deps),
    );
    expect(byName.result).toMatchObject({ status: 'not_found' });
    expect(byName.clientAction).toBeNull();

    // A handle of B's conversation names B's business; A's session cannot read it.
    const foreign = memoryHandleMap();
    const handle = await foreign.issue('workspace', ids.foreign);
    const byHandle = executed(
      await executeToolCall(switchCall({ workspace_id: handle }), turnOf(foreign), deps),
    );
    expect(byHandle.result).toMatchObject({ status: 'not_found' });
    const unarchive = await executeToolCall(
      callOf('workspaces__unarchive', { workspace_id: handle }),
      turnOf(foreign),
      deps,
    );
    expect(unarchive).toMatchObject({ status: 'failed', error: { code: 'not_found' } });
  });
});

describe('[T4.1-09] a conversation whose workspace was deleted', () => {
  test('the list and the switch still run, in the portfolio; every other tool is not found', async () => {
    const closed = await workspaceOf('فرع مقفول', 'a9');
    // Deletion is F0.10's (`deletion_requests`); here the row is marked as its job would leave it.
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [A]);
    await owner.query(`UPDATE workspaces SET deleted_at = now() WHERE id = $1`, [closed]);
    const handles = memoryHandleMap();
    const turn = turnOf(handles, { workspaceId: closed });

    const listed = executed(
      await executeToolCall(callOf('workspaces__list', { include_archived: false }), turn, deps),
    );
    const result = listed.result as { workspaces: { name: string }[]; active: string | null };
    expect(result.active).toBeNull();
    expect(result.workspaces.map(({ name }) => name)).toContain('المطعم');
    expect(result.workspaces.map(({ name }) => name)).not.toContain('فرع مقفول');

    const switched = executed(await executeToolCall(switchCall({ name: 'المطعم' }), turn, deps));
    expect(switched.clientAction).toEqual({
      type: 'set_scope',
      scope: { kind: 'workspace', id: ids.restaurant },
    });
    const portfolio = executed(await executeToolCall(switchCall({ portfolio: true }), turn, deps));
    expect(portfolio.clientAction).toEqual({ type: 'set_scope', scope: { kind: 'portfolio' } });

    for (const [name, args] of [
      ['people__search', { query: 'حسن', workspace_id: null }],
      ['workspaces__unarchive', { workspace_id: 'W1' }],
    ] as const) {
      expect(await executeToolCall(callOf(name, args), turn, deps)).toMatchObject({
        status: 'rejected',
        error: { code: 'not_found', fields: ['workspaces'] },
      });
    }
  });
});
