// SPDX-License-Identifier: AGPL-3.0-only
// The executor of the agent tools on Postgres (E3 F3.2 Behavior 3, T3.2-03): one action group per call, replay by
// idempotency key, the walls of the tenant, the write caps, and the owner's locks and workspace asking before a write.
import {
  type AnyCommand,
  createItem,
  createWorkspace,
  itemPrioritySchema,
  setPriority,
  type Session,
  updateItem,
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
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../define.js';
import { toolRegistry } from '../registry.js';
import { bulkAbove, defineToolSchema, type PreviewLocale } from '../schema/index.js';
import { type ExecutorDependencies, executeToolCall, type TurnContext } from './execute.js';
import { argsHashOf } from './keys.js';
import { modelResultOf, type ToolCallOutcome } from './outcome.js';
import { snapshotOf } from './snapshot.js';

const { action_groups, action_log, item_field_locks, items, tenants, users } = schema;

const [A, B] = [testId(1), testId(2)];
const session: Session = { tenantId: A, userId: testId(11) };
const other: Session = { tenantId: B, userId: testId(12) };
const now = new Date('2027-01-02T09:00:00.000Z');
const conversationId = testId(21);

let count = 1000;
const newId = () => testId(count++);

const createNotes = defineTool(
  defineToolSchema({
    name: 'items.create',
    description: 'Create notes. e.g. «سجّل اشتري ورق»',
    input: z.strictObject({
      workspace_id: z.uuid(),
      titles: z.array(z.string().min(1)).min(1).max(20),
    }),
    tier: 'write',
    risk: ({ titles }) => bulkAbove(titles.length),
    describe: ({ titles }, { t }) => t('tools.items.create', { count: titles.length }),
    scope: 'workspace',
  }),
  {
    command: createItem,
    args: ({ workspace_id, titles }, context) =>
      titles.map((title) => ({ id: context.newId(), workspace_id, type: 'note' as const, title })),
    project: ({ changes }) => ({
      created: changes
        .filter(({ entity_type, before }) => entity_type === 'items' && before === null)
        .map(({ entity_id }) => entity_id),
    }),
  },
);

const rename = defineTool(
  defineToolSchema({
    name: 'items.update',
    description: 'Rename an item. e.g. «غيّر اسم التاسك»',
    input: z.strictObject({ item_id: z.uuid(), title: z.string().min(1) }),
    tier: 'write',
    describe: (_input, { t }) => t('tools.items.update'),
    scope: 'workspace',
  }),
  {
    command: updateItem,
    args: ({ item_id, title }) => [{ id: item_id, patch: { title } }],
    project: ({ changes }) => ({ changed: changes.length }),
  },
);

const prioritize = defineTool(
  defineToolSchema({
    name: 'items.set_priority',
    description: 'Set the priority of an item. e.g. «خليها مهمة»',
    input: z.strictObject({ item_id: z.uuid(), priority: itemPrioritySchema }),
    tier: 'write',
    describe: (_input, { t }) => t('tools.items.set_priority'),
    scope: 'workspace',
  }),
  {
    command: setPriority,
    args: ({ item_id, priority }) => [{ id: item_id, priority }],
    project: ({ changes }) => ({ changed: changes.length }),
  },
);

const getItem = defineTool(
  defineToolSchema({
    name: 'items.get',
    description: 'Get one item. e.g. «وريني التاسك ده»',
    input: z.strictObject({ item_id: z.uuid() }),
    tier: 'read',
    describe: (_input, { t }) => t('tools.items.get'),
    scope: 'workspace',
  }),
  {
    query: ({ get }, { item_id }) => get('items', item_id),
    project: (row) => (row ? { title: row['title'] ?? null } : { found: false }),
  },
);

// The registry checks that every tool runs a registered command of core.
const tools = toolRegistry([createNotes, rename, prioritize, getItem]);

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let deps: ExecutorDependencies;
const place = { [A]: { w1: '', w2: '' }, [B]: { w1: '', w2: '' } };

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
  deps = { db, tools, now: () => now, newId, preview };
  for (const scope of [session, other]) {
    const [w1, w2] = [newId(), newId()];
    await db.withTenant(scope, async (tx) => {
      await asOwner(tx, createWorkspace, { id: w1, name: `مكتب ${w1}`, sort_key: 'a0' }, scope);
      await asOwner(tx, createWorkspace, { id: w2, name: `مطعم ${w2}`, sort_key: 'a1' }, scope);
    });
    place[scope.tenantId] = { w1, w2 };
  }
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const w1 = () => place[A]?.w1 ?? '';
const w2 = () => place[A]?.w2 ?? '';

const turnOf = (patch: Partial<TurnContext> = {}): TurnContext => ({
  session,
  turnId: newId(),
  channel: 'app',
  tainted: false,
  allowed: new Set(tools.names),
  externalRequested: false,
  workspaceId: w1(),
  approval: null,
  ...patch,
});

const callOf = (name: string, args: unknown, position = { messageId: newId(), index: 0 }) => ({
  name,
  args,
  conversationId,
  ...position,
});

/** A note the owner made, in a workspace of the scope, with a priority the owner set (so locked). */
async function noteOf(scope = session, workspace = w1(), priority?: number) {
  const id = newId();
  await db.withTenant(scope, (tx) =>
    asOwner(
      tx,
      createItem,
      { id, workspace_id: workspace, type: 'note', title: 'ورق طباعة', priority },
      scope,
    ),
  );
  return id;
}

const itemOf = (id: string, scope = session) =>
  db.withTenant(scope, async (tx) => {
    const [row] = await tx.select().from(items).where(eq(items.id, id));
    return row;
  });

const groupsOf = (toolCallId: string, scope = session) =>
  db.withTenant(scope, (tx) =>
    tx
      .select()
      .from(action_groups)
      .where(eq(action_groups.source, 'agent'))
      .then((rows) => rows.filter((row) => row.source_ref?.['tool_call_id'] === toolCallId)),
  );

/** What the owner saw on the card of a held call, as the confirm route passes it back. */
const approvalOf = (outcome: ToolCallOutcome) => {
  if (outcome.status !== 'awaiting_confirmation') throw new Error(`not held: ${outcome.status}`);
  return {
    escalations: outcome.escalations,
    lockedFields: outcome.lockedFields,
    snapshot: outcome.snapshot,
  };
};

const executed = (outcome: ToolCallOutcome) => {
  if (outcome.status !== 'executed') throw new Error(`not executed: ${JSON.stringify(outcome)}`);
  return outcome;
};

describe('[F3.2] one action group per call', () => {
  test('a write of two notes is one group of the agent, named by the call, with its ar/en summary', async () => {
    const turn = turnOf();
    const outcome = executed(
      await executeToolCall(
        callOf('items__create', { workspace_id: w1(), titles: ['اشتري ورق', 'كلّم المورد'] }),
        turn,
        deps,
      ),
    );
    const created = (outcome.result as { created: string[] }).created;
    expect(created).toHaveLength(2);
    expect(outcome).toMatchObject({ toolName: 'items.create', risk: 'write', replayed: false });
    expect(modelResultOf(outcome)).toEqual({ ok: true, result: { created } });

    const [group, ...more] = await groupsOf(outcome.toolCallId);
    expect(more).toEqual([]);
    expect(group).toMatchObject({
      id: outcome.actionGroupId,
      user_id: session.userId,
      source: 'agent',
      actor: { kind: 'agent', user_id: session.userId, ref: { turn_id: turn.turnId } },
      source_ref: {
        tool_call_id: outcome.toolCallId,
        turn_id: turn.turnId,
        conversation_id: conversationId,
        tool_name: 'items.create',
        args_hash: argsHashOf('items.create', {
          workspace_id: w1(),
          titles: ['اشتري ورق', 'كلّم المورد'],
        }),
      },
      summary: {
        ar: 'ar:tools.items.create{"count":2}',
        en: 'en:tools.items.create{"count":2}',
      },
    });
    const log = await db.withTenant(session, (tx) =>
      tx
        .select({
          seq: action_log.seq,
          entity_id: action_log.entity_id,
          command: action_log.command,
        })
        .from(action_log)
        .where(eq(action_log.group_id, outcome.actionGroupId ?? ''))
        .orderBy(asc(action_log.seq)),
    );
    expect(log).toEqual([
      { seq: 1, entity_id: created[0], command: 'items.create' },
      { seq: 2, entity_id: created[1], command: 'items.create' },
    ]);
    expect(await itemOf(created[0] ?? '')).toMatchObject({ created_by: { kind: 'agent' } });
  });

  test('a read runs under the tenant and writes no group', async () => {
    const id = await noteOf();
    const outcome = executed(
      await executeToolCall(callOf('items__get', { item_id: id }), turnOf(), deps),
    );
    expect(outcome.result).toEqual({ title: 'ورق طباعة' });
    expect(outcome.actionGroupId).toBeUndefined();
    expect(await groupsOf(outcome.toolCallId)).toEqual([]);
  });
});

describe('[F3.2-AC4] idempotency', () => {
  test('the same call again changes nothing more and returns the stored result', async () => {
    const position = { messageId: newId(), index: 1 };
    const call = callOf('items__create', { workspace_id: w1(), titles: ['مرة واحدة'] }, position);
    const first = executed(await executeToolCall(call, turnOf(), deps));
    const again = executed(await executeToolCall(call, turnOf(), deps));
    expect(again).toEqual({ ...first, replayed: true });
    expect(await groupsOf(first.toolCallId)).toHaveLength(1);
    const rows = await db.withTenant(session, (tx) =>
      tx.select({ id: items.id }).from(items).where(eq(items.title, 'مرة واحدة')),
    );
    expect(rows).toHaveLength(1);
  });

  test('two tries at the same moment run it once', async () => {
    const call = callOf('items__create', { workspace_id: w1(), titles: ['في نفس اللحظة'] });
    const outcomes = (
      await Promise.all([1, 2, 3].map(() => executeToolCall(call, turnOf(), deps)))
    ).map(executed);
    expect(outcomes.filter(({ replayed }) => !replayed)).toHaveLength(1);
    expect(new Set(outcomes.map(({ actionGroupId }) => actionGroupId)).size).toBe(1);
    expect(new Set(outcomes.map(({ result }) => JSON.stringify(result))).size).toBe(1);
    const rows = await db.withTenant(session, (tx) =>
      tx.select({ id: items.id }).from(items).where(eq(items.title, 'في نفس اللحظة')),
    );
    expect(rows).toHaveLength(1);
  });

  test('the same position with other arguments or another tool runs nothing and gives no stored result', async () => {
    const id = await noteOf();
    const position = { messageId: newId(), index: 0 };
    const first = executed(
      await executeToolCall(
        callOf('items__update', { item_id: id, title: 'الأول' }, position),
        turnOf(),
        deps,
      ),
    );
    for (const [name, args] of [
      ['items__update', { item_id: id, title: 'التاني' }],
      ['items__set_priority', { item_id: id, priority: 3 }],
    ] as const) {
      const other = await executeToolCall(callOf(name, args, position), turnOf(), deps);
      expect(other).toMatchObject({
        status: 'rejected',
        toolCallId: first.toolCallId,
        error: { code: 'idempotency_conflict' },
      });
      expect(modelResultOf(other)).not.toHaveProperty('result');
    }
    expect(await itemOf(id)).toMatchObject({ title: 'الأول', priority: null });
    expect(await groupsOf(first.toolCallId)).toHaveLength(1);
  });

  test('another position is another call', async () => {
    const messageId = newId();
    const args = { workspace_id: w1(), titles: ['مرتين'] };
    const first = executed(
      await executeToolCall(callOf('items__create', args, { messageId, index: 0 }), turnOf(), deps),
    );
    const second = executed(
      await executeToolCall(callOf('items__create', args, { messageId, index: 1 }), turnOf(), deps),
    );
    expect(second.replayed).toBe(false);
    expect(second.toolCallId).not.toBe(first.toolCallId);
  });
});

describe('[F3.2-AC5] the walls of the tenant', () => {
  test('an item of another tenant is not found, for writes and reads, and nothing is written', async () => {
    const theirs = await noteOf(other, place[B]?.w1);
    const write = await executeToolCall(
      callOf('items__update', { item_id: theirs, title: 'مسروق' }),
      turnOf(),
      deps,
    );
    expect(write).toMatchObject({ status: 'failed', error: { code: 'not_found' } });
    expect(await groupsOf(write.toolCallId)).toEqual([]);
    expect(await itemOf(theirs, other)).toMatchObject({ title: 'ورق طباعة' });

    const read = executed(
      await executeToolCall(callOf('items__get', { item_id: theirs }), turnOf(), deps),
    );
    expect(read.result).toEqual({ found: false });
  });

  test('a new item in a workspace of another tenant is not found', async () => {
    const outcome = await executeToolCall(
      callOf('items__create', { workspace_id: place[B]?.w1, titles: ['هنا'] }),
      turnOf({ workspaceId: null }),
      deps,
    );
    expect(outcome).toMatchObject({ status: 'failed', error: { code: 'not_found' } });
  });

  test('a conversation in a workspace of another tenant runs nothing', async () => {
    const outcome = await executeToolCall(
      callOf('items__get', { item_id: testId(99) }),
      turnOf({ workspaceId: place[B]?.w1 ?? '' }),
      deps,
    );
    expect(outcome).toMatchObject({
      status: 'rejected',
      error: { code: 'not_found', fields: ['workspaces'] },
    });
  });

  test('the same position in two tenants is two calls', async () => {
    const position = { messageId: newId(), index: 0 };
    const mine = await executeToolCall(
      callOf('items__get', { item_id: testId(99) }, position),
      turnOf(),
      deps,
    );
    const theirs = await executeToolCall(
      callOf('items__get', { item_id: testId(99) }, position),
      turnOf({ session: other, workspaceId: null }),
      deps,
    );
    expect(theirs.toolCallId).not.toBe(mine.toolCallId);
  });
});

describe('[F3.2] write caps', () => {
  test('the write after the cap of the turn is refused and changes nothing; the next turn writes', async () => {
    const limited = { ...deps, limits: { perTurn: 2, perDay: 1000 } };
    const turn = turnOf();
    const create = (title: string, current = turn) =>
      executeToolCall(
        callOf('items__create', { workspace_id: w1(), titles: [title] }),
        current,
        limited,
      );
    executed(await create('واحد'));
    executed(await create('اتنين'));
    const third = await create('تلاتة');
    expect(third).toMatchObject({ status: 'rejected', error: { code: 'write_cap_reached' } });
    expect(await itemsTitled('تلاتة')).toBe(0);
    // A read is not a write.
    executed(await executeToolCall(callOf('items__get', { item_id: testId(99) }), turn, limited));
    executed(await create('تلاتة', turnOf()));
  });

  test('the cap of the day counts every turn of the user, and the owner’s approval passes it', async () => {
    const limited = { ...deps, limits: { perTurn: 50, perDay: 1 } };
    const bw1 = place[B]?.w1 ?? '';
    const turn = (patch: Partial<TurnContext> = {}) =>
      turnOf({ session: other, workspaceId: bw1, ...patch });
    const create = (title: string, current = turn()) =>
      executeToolCall(
        callOf('items__create', { workspace_id: bw1, titles: [title] }),
        current,
        limited,
      );
    executed(await create('النهارده'));
    expect(await create('تاني')).toMatchObject({
      status: 'rejected',
      error: { code: 'write_cap_reached', message: expect.stringMatching(/in a day/) as unknown },
    });
    const nothingShown = await snapshotOf([], () => Promise.resolve(undefined));
    const approval = { escalations: [], lockedFields: [], snapshot: nothingShown };
    executed(await create('وافقت عليه', turn({ approval })));
  });
});

const itemsTitled = (title: string, scope = session) =>
  db.withTenant(
    scope,
    async (tx) => (await tx.select().from(items).where(eq(items.title, title))).length,
  );

describe('[F3.2] asking the owner instead of writing', () => {
  test('a write of a field the owner locked waits, changes nothing, and runs once approved', async () => {
    const id = await noteOf(session, w1(), 2);
    const call = callOf('items__set_priority', { item_id: id, priority: 1 });
    const held = await executeToolCall(call, turnOf(), deps);
    expect(held).toMatchObject({
      status: 'awaiting_confirmation',
      escalations: ['locked_field'],
      lockedFields: [`${id}:priority`],
      input: { item_id: id, priority: 1 },
      preview: { ar: 'ar:tools.items.set_priority', en: 'en:tools.items.set_priority' },
    });
    expect(modelResultOf(held)).toMatchObject({ ok: true, status: 'awaiting_confirmation' });
    expect(await itemOf(id)).toMatchObject({ priority: 2 });
    expect(await groupsOf(held.toolCallId)).toEqual([]);

    const approved = executed(
      await executeToolCall(call, turnOf({ approval: approvalOf(held) }), deps),
    );
    expect(approved.actionGroupId).toBeDefined();
    expect(await itemOf(id)).toMatchObject({ priority: 1 });
  });

  test('a field that is not locked, or whose lock the owner took away, is written', async () => {
    const id = await noteOf(session, w1(), 2);
    executed(
      await executeToolCall(
        callOf('items__update', { item_id: id, title: 'عنوان جديد' }),
        turnOf(),
        deps,
      ),
    );
    await db.withTenant(session, (tx) =>
      tx.update(item_field_locks).set({ unlocked_at: now }).where(eq(item_field_locks.item_id, id)),
    );
    executed(
      await executeToolCall(
        callOf('items__set_priority', { item_id: id, priority: 4 }),
        turnOf(),
        deps,
      ),
    );
    expect(await itemOf(id)).toMatchObject({ title: 'عنوان جديد', priority: 4 });
  });

  test('[F3.2] a write in another workspace than the conversation’s waits as bulk', async () => {
    const outcome = await executeToolCall(
      callOf('items__create', { workspace_id: w2(), titles: ['في المطعم'] }),
      turnOf(),
      deps,
    );
    expect(outcome).toMatchObject({
      status: 'awaiting_confirmation',
      risk: 'bulk',
      escalations: ['cross_workspace'],
    });
    expect(await itemsTitled('في المطعم')).toBe(0);
  });

  test('[F3.2-AC2] six items are bulk: confirmation first, nothing changes until approved', async () => {
    const titles = ['١', '٢', '٣', '٤', '٥', '٦'].map((n) => `بند ${n}`);
    const call = callOf('items__create', { workspace_id: w1(), titles });
    const held = await executeToolCall(call, turnOf(), deps);
    expect(held).toMatchObject({
      status: 'awaiting_confirmation',
      risk: 'bulk',
      escalations: ['bulk'],
      lockedFields: [],
    });
    expect(await itemsTitled('بند ١')).toBe(0);
    executed(await executeToolCall(call, turnOf({ approval: approvalOf(held) }), deps));
    expect(await itemsTitled('بند ٦')).toBe(1);
  });

  test('a call held before running still shows the locked fields and workspaces its run would write', async () => {
    const id = await noteOf(session, w1(), 2);
    const held = await executeToolCall(
      callOf('items__set_priority', { item_id: id, priority: 1 }),
      turnOf({ tainted: true }),
      deps,
    );
    expect(held).toMatchObject({
      status: 'awaiting_confirmation',
      escalations: ['tainted', 'locked_field'],
      lockedFields: [`${id}:priority`],
    });
    const titles = ['١', '٢', '٣', '٤', '٥', '٦'].map((n) => `مطعم ${n}`);
    expect(
      await executeToolCall(
        callOf('items__create', { workspace_id: w2(), titles }),
        turnOf(),
        deps,
      ),
    ).toMatchObject({
      status: 'awaiting_confirmation',
      risk: 'bulk',
      escalations: ['bulk', 'cross_workspace'],
    });
    // The dry run was rolled back.
    expect(await itemOf(id)).toMatchObject({ priority: 2 });
    expect(await itemsTitled('مطعم ١')).toBe(0);
  });

  test('an approved call that would write more than its preview showed is held again (stale preview)', async () => {
    const id = await noteOf(session, w1(), 2);
    const unlock = (unlocked_at: Date | null) =>
      db.withTenant(session, (tx) =>
        tx.update(item_field_locks).set({ unlocked_at }).where(eq(item_field_locks.item_id, id)),
      );
    await unlock(now);
    const call = callOf('items__set_priority', { item_id: id, priority: 1 });
    const held = await executeToolCall(call, turnOf({ tainted: true }), deps);
    expect(held).toMatchObject({ escalations: ['tainted'], lockedFields: [] });
    // The owner locks the priority again before approving the card, which did not mention it.
    await unlock(null);
    const again = await executeToolCall(call, turnOf({ approval: approvalOf(held) }), deps);
    expect(again).toMatchObject({
      status: 'awaiting_confirmation',
      escalations: ['tainted', 'locked_field'],
      lockedFields: [`${id}:priority`],
    });
    expect(await itemOf(id)).toMatchObject({ priority: 2 });
    executed(await executeToolCall(call, turnOf({ approval: approvalOf(again) }), deps));
    expect(await itemOf(id)).toMatchObject({ priority: 1 });
  });

  test('[F3.2-AC3a] in a tainted turn a write waits for the owner', async () => {
    const outcome = await executeToolCall(
      callOf('items__create', { workspace_id: w1(), titles: ['من رسالة'] }),
      turnOf({ tainted: true }),
      deps,
    );
    expect(outcome).toMatchObject({ status: 'awaiting_confirmation', escalations: ['tainted'] });
    expect(await itemsTitled('من رسالة')).toBe(0);
  });
});

describe('[F3.2] calls the model got wrong run nothing', () => {
  test.each([
    ['a made-up tool', 'items__explode', {}, 'unknown_tool'],
    ['a dotted name', 'items.create', { workspace_id: testId(98), titles: ['x'] }, 'unknown_tool'],
    [
      'a field the tool does not read',
      'items__create',
      { workspace_id: testId(98), titles: ['x'], user_id: testId(97) },
      'invalid_args',
    ],
    [
      'a title instead of an id',
      'items__update',
      { item_id: 'ورق طباعة', title: 'x' },
      'invalid_args',
    ],
  ])('%s', async (_case, name, args, code) => {
    const outcome = await executeToolCall(callOf(name, args), turnOf(), deps);
    expect(outcome).toMatchObject({ status: 'rejected', error: { code } });
    expect(await groupsOf(outcome.toolCallId)).toEqual([]);
  });

  test('a tool outside the allow-list of the step is refused', async () => {
    const outcome = await executeToolCall(
      callOf('items__create', { workspace_id: w1(), titles: ['ممنوع'] }),
      turnOf({ allowed: new Set(['items.get']) }),
      deps,
    );
    expect(outcome).toMatchObject({ status: 'rejected', error: { code: 'tool_not_allowed' } });
    expect(await itemsTitled('ممنوع')).toBe(0);
  });
});
