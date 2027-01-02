// SPDX-License-Identifier: AGPL-3.0-only
// The F4.2 tools through the executor on Postgres (T4.2-11): projects are listed with handles, made at the end of their
// list, edited with their status in one action group, archived and moved only once the owner confirms (with the count
// of the items that go, F4.2-AC3); tags are found or made by name; a status change of several items is all or nothing;
// and another tenant's rows are not found.
import { type AnyCommand, createWorkspace, type Session } from '@dawwen/core';
import {
  createDatabase,
  createRepo,
  type Database,
  type JobQueue,
  migrate,
  runCommand,
  schema,
  type Transaction,
} from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { and, eq, inArray, isNull } from 'drizzle-orm';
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

const { action_groups, item_tags, items, projects, tags, tenants, users } = schema;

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
/** The office and the shop of each tenant. */
const place = { [A]: { office: '', shop: '' }, [B]: { office: '', shop: '' } };
const office = (scope = session) => place[scope.tenantId]?.office ?? '';
const shop = (scope = session) => place[scope.tenantId]?.shop ?? '';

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
    for (const key of ['office', 'shop'] as const) {
      const id = newId();
      await db.withTenant(scope, (tx) =>
        asOwner(tx, createWorkspace, { id, name: `${key} ${id}`, sort_key: 'a0' }, scope),
      );
      const places = place[scope.tenantId];
      if (places) places[key] = id;
    }
  }
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Rows the owner made, written as the Repo writes them. */
const seed = (scope: Session, write: (repo: ReturnType<typeof createRepo>) => Promise<void>) =>
  db.withTenant(scope, (tx) =>
    write(createRepo(tx, scope.tenantId, { kind: 'user', user_id: scope.userId })),
  );

/** A project of the workspace with `tasks` open tasks in it. */
async function projectOf(
  workspace: string,
  { tasks = 0, scope = session, sortKey = 'a0', name = `مشروع ${count}` } = {},
) {
  const id = newId();
  const taskIds = Array.from({ length: tasks }, () => newId());
  await seed(scope, async (repo) => {
    await repo.insert('projects', { id, workspace_id: workspace, name, sort_key: sortKey });
    for (const taskId of taskIds) {
      await repo.insert('items', {
        id: taskId,
        workspace_id: workspace,
        project_id: id,
        type: 'task',
        status: 'todo',
        title: `مهمة ${taskId}`,
        sort_key: 'a0',
      });
    }
  });
  return { id, taskIds };
}

/** An item of the workspace: a task, or a note (which has no status). */
async function itemOf(workspace: string, { type = 'task', scope = session } = {}) {
  const id = newId();
  await seed(scope, (repo) =>
    repo.insert('items', {
      id,
      workspace_id: workspace,
      type,
      status: type === 'task' ? 'todo' : null,
      title: `حاجة ${id}`,
      sort_key: 'a0',
    }),
  );
  return id;
}

async function tagOf(name: string, workspace: string | null, scope = session) {
  const id = newId();
  await seed(scope, (repo) => repo.insert('tags', { id, workspace_id: workspace, name }));
  return id;
}

const read = <T>(query: (tx: Transaction) => Promise<T>, scope = session) =>
  db.withTenant(scope, query);

const projectRow = async (id: string) =>
  (await read((tx) => tx.select().from(projects).where(eq(projects.id, id))))[0];

const itemRows = (ids: readonly string[]) =>
  read((tx) =>
    tx
      .select()
      .from(items)
      .where(inArray(items.id, [...ids])),
  );

const liveTagsOf = (itemId: string) =>
  read((tx) =>
    tx
      .select({ name: tags.name, workspace_id: tags.workspace_id, id: tags.id })
      .from(item_tags)
      .innerJoin(tags, eq(tags.id, item_tags.tag_id))
      .where(and(eq(item_tags.item_id, itemId), isNull(item_tags.deleted_at))),
  );

const groupsOf = (toolCallId: string) =>
  read((tx) =>
    tx
      .select()
      .from(action_groups)
      .where(eq(action_groups.source, 'agent'))
      .then((rows) => rows.filter((row) => row.source_ref?.['tool_call_id'] === toolCallId)),
  );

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

/** Runs a call in a conversation that was shown these entities (so it holds their handles). */
const run = (handles: HandleMap, name: string, args: unknown, patch: Partial<TurnContext> = {}) =>
  executeToolCall(callOf(name, args), turnOf(handles, patch), deps);

describe('[T4.2-11] projects.list and projects.create', () => {
  test('lists the projects of a business with handles and counts, never ids', async () => {
    const workspace = newId();
    await db.withTenant(session, (tx) =>
      asOwner(tx, createWorkspace, { id: workspace, name: 'المطعم', sort_key: 'b0' }),
    );
    const first = await projectOf(workspace, { tasks: 2, sortKey: 'a0', name: 'الفروع' });
    await projectOf(workspace, { sortKey: 'a5', name: 'التسويق' });
    const handles = memoryHandleMap();
    const W = await handles.issue('workspace', workspace);
    const outcome = executed(
      await run(handles, 'projects__list', { workspace_id: W, statuses: null }),
    );
    expect(outcome.result).toEqual({
      projects: [
        {
          h: 'J1',
          name: 'الفروع',
          status: 'active',
          business: W,
          group: null,
          target_date: null,
          items: { open: 2, done: 0 },
        },
        expect.objectContaining({ h: 'J2', name: 'التسويق' }),
      ],
    });
    expect(await handles.resolve('project', 'J1')).toBe(first.id);
    expect(JSON.stringify(modelResultOf(outcome))).not.toMatch(UUID);
  });

  test('makes a project at the end of the list of the conversation’s business, in one action group', async () => {
    const workspace = newId();
    await db.withTenant(session, (tx) =>
      asOwner(tx, createWorkspace, { id: workspace, name: 'الفرع', sort_key: 'c0' }),
    );
    await projectOf(workspace, { sortKey: 'a5' });
    const handles = memoryHandleMap();
    const outcome = executed(
      await run(
        handles,
        'projects__create',
        {
          workspace_id: null,
          name: 'افتتاح فرع التجمع',
          description: null,
          target_date: '2027-03-01',
        },
        { workspaceId: workspace },
      ),
    );
    expect(outcome.result).toEqual({ created: 'J1' });
    const id = (await handles.resolve('project', 'J1')) ?? '';
    const row = await projectRow(id);
    expect(row).toMatchObject({
      workspace_id: workspace,
      name: 'افتتاح فرع التجمع',
      status: 'active',
      target_date: '2027-03-01',
    });
    expect((row?.sort_key ?? '') > 'a5').toBe(true);
    expect(await groupsOf(outcome.toolCallId)).toHaveLength(1);
  });

  test('a conversation over every business must name one: refused, nothing made', async () => {
    const outcome = await run(memoryHandleMap(), 'projects__create', {
      workspace_id: null,
      name: 'بلا نشاط',
      description: null,
      target_date: null,
    });
    expect(outcome).toMatchObject({
      status: 'failed',
      error: { code: 'refused', fields: ['E_INVALID_ARGS', 'workspace_id'] },
    });
    expect(
      await read((tx) => tx.select().from(projects).where(eq(projects.name, 'بلا نشاط'))),
    ).toEqual([]);
  });
});

describe('[T4.2-11] projects.update', () => {
  test('a rename and a status change run in one action group, which one undo reverts', async () => {
    const { id } = await projectOf(office());
    const handles = memoryHandleMap();
    const J = await handles.issue('project', id);
    const outcome = executed(
      await run(handles, 'projects__update', {
        project_id: J,
        name: 'الحملة الجديدة',
        description: null,
        target_date: null,
        status: 'paused',
      }),
    );
    expect(outcome.result).toEqual({ updated: J, fields: ['name', 'status'] });
    expect(await projectRow(id)).toMatchObject({ name: 'الحملة الجديدة', status: 'paused' });
    expect(await groupsOf(outcome.toolCallId)).toHaveLength(1);
  });

  test('archiving waits for the owner (bulk), changes nothing, and runs once approved', async () => {
    const { id } = await projectOf(office());
    const handles = memoryHandleMap();
    const J = await handles.issue('project', id);
    const args = {
      project_id: J,
      name: null,
      description: null,
      target_date: null,
      status: 'archived',
    };
    const call = callOf('projects__update', args);
    const card = held(await executeToolCall(call, turnOf(handles), deps));
    expect(card).toMatchObject({
      risk: 'bulk',
      escalations: ['bulk'],
      preview: {
        ar: 'ar:tools.projects.set_status{"status":"ar:projects.status_archived"}',
      },
    });
    expect(await projectRow(id)).toMatchObject({ status: 'active' });
    executed(await executeToolCall(call, turnOf(handles, { approval: approvalOf(card) }), deps));
    expect(await projectRow(id)).toMatchObject({ status: 'archived' });
  });

  test('a rename with an archive is held with a preview that names both, and writes neither', async () => {
    const { id } = await projectOf(office(), { name: 'قبل' });
    const handles = memoryHandleMap();
    const card = held(
      await run(handles, 'projects__update', {
        project_id: await handles.issue('project', id),
        name: 'بعد',
        description: null,
        target_date: null,
        status: 'archived',
      }),
    );
    expect(card).toMatchObject({
      risk: 'bulk',
      preview: {
        en: 'en:tools.projects.update_and_set_status{"count":1,"status":"en:projects.status_archived"}',
      },
    });
    expect(await projectRow(id)).toMatchObject({ name: 'قبل', status: 'active' });
  });

  test('a transition the project cannot make is refused, and the rename with it is rolled back', async () => {
    const { id } = await projectOf(office(), { name: 'الاسم الأول' });
    await seed(session, (repo) => repo.update('projects', id, { status: 'paused' }));
    const handles = memoryHandleMap();
    const outcome = await run(handles, 'projects__update', {
      project_id: await handles.issue('project', id),
      name: 'اسم تاني',
      description: null,
      target_date: null,
      status: 'done',
    });
    expect(outcome).toMatchObject({
      status: 'failed',
      error: { code: 'refused', fields: ['E_STATUS_TRANSITION', 'status'] },
    });
    expect(await projectRow(id)).toMatchObject({
      status: 'paused',
      name: 'الاسم الأول',
    });
  });
});

describe('[T4.2-11] projects.move (bulk)', () => {
  test('[F4.2-AC3] a project with 12 items (and a deleted one) waits with the count on the card, then moves them all in one group', async () => {
    const { id, taskIds } = await projectOf(office(), { tasks: 13 });
    const [tagged = '', deleted = ''] = taskIds;
    // In Recently deleted: it goes with its project, but the owner does not count it.
    await seed(session, (repo) => repo.update('items', deleted, { deleted_at: now.toISOString() }));
    const officeTag = await tagOf(`مكتب ${count}`, office());
    const everywhere = await tagOf(`عام ${count}`, null);
    const handles = memoryHandleMap();
    const J = await handles.issue('project', id);
    const W = await handles.issue('workspace', shop());
    const I = await handles.issue('item', tagged);
    for (const tag of [officeTag, everywhere]) {
      const name = (await read((tx) => tx.select().from(tags).where(eq(tags.id, tag))))[0]?.name;
      executed(await run(handles, 'tags__apply', { item_ids: [I], tag: name }));
    }

    const call = callOf('projects__move', { project_id: J, workspace_id: W });
    const card = held(await executeToolCall(call, turnOf(handles), deps));
    expect(card).toMatchObject({
      risk: 'bulk',
      // Bulk by its tier, and it writes in two businesses.
      escalations: ['bulk', 'cross_workspace'],
      preview: { ar: 'ar:tools.projects.move', en: 'en:tools.projects.move' },
      card: {
        kind: 'move_project',
        project_id: id,
        from_workspace_id: office(),
        to_workspace_id: shop(),
        items: 12,
      },
    });
    expect(modelResultOf(card)).toMatchObject({ status: 'awaiting_confirmation' });
    expect((await itemRows(taskIds)).every((row) => row.workspace_id === office())).toBe(true);

    const moved = executed(
      await executeToolCall(call, turnOf(handles, { approval: approvalOf(card) }), deps),
    );
    expect(moved.result).toEqual({ moved: J, to: W });
    expect(await projectRow(id)).toMatchObject({ workspace_id: shop() });
    expect((await itemRows(taskIds)).every((row) => row.workspace_id === shop())).toBe(true);
    // The office's tag stays behind (F4.2 Behavior 5); the tenant-wide one goes with the item.
    expect((await liveTagsOf(tagged)).map((row) => row.id)).toEqual([everywhere]);
    expect(await groupsOf(moved.toolCallId)).toHaveLength(1);

    // The same call again is a replay: nothing runs twice.
    const again = executed(
      await executeToolCall(call, turnOf(handles, { approval: approvalOf(card) }), deps),
    );
    expect(again).toMatchObject({ replayed: true, result: { moved: J, to: W } });
    expect(await groupsOf(moved.toolCallId)).toHaveLength(1);
  });
});

describe('[T4.2-11] tags.apply and tags.remove', () => {
  test('finds a tenant-wide tag, or makes one in the item’s business, in the one action group', async () => {
    const [first, second] = [await itemOf(office()), await itemOf(office())];
    const everywhere = await tagOf('ضرايب', null);
    const handles = memoryHandleMap();
    const ids = [await handles.issue('item', first), await handles.issue('item', second)];

    const applied = executed(await run(handles, 'tags__apply', { item_ids: ids, tag: '#ضرايب' }));
    expect(applied.result).toEqual({ tag: 'ضرايب', items: ids, tagged: 2, created: false });
    expect((await liveTagsOf(first)).map((row) => row.id)).toEqual([everywhere]);

    const made = executed(await run(handles, 'tags__apply', { item_ids: ids, tag: 'مورّدين جدد' }));
    expect(made.result).toMatchObject({ tagged: 2, created: true });
    const [tag] = (await liveTagsOf(second)).filter((row) => row.name === 'مورّدين جدد');
    expect(tag).toMatchObject({ workspace_id: office() });
    expect(await groupsOf(made.toolCallId)).toHaveLength(1);

    // Applying it again changes nothing, and makes no second tag.
    const twice = executed(await run(handles, 'tags__apply', { item_ids: ids, tag: 'موردين جدد' }));
    expect(twice.result).toMatchObject({ tagged: 0, created: false });

    const removed = executed(
      await run(handles, 'tags__remove', { item_ids: [ids[0]], tag: 'موردين جدد' }),
    );
    expect(removed.result).toMatchObject({ untagged: 1 });
    expect((await liveTagsOf(first)).map((row) => row.name)).toEqual(['ضرايب']);
  });

  test('a tag of another business is not put on the item: it gets one of its own business', async () => {
    const item = await itemOf(office());
    const shops = await tagOf('للمحل بس', shop());
    const handles = memoryHandleMap();
    executed(
      await run(handles, 'tags__apply', {
        item_ids: [await handles.issue('item', item)],
        tag: 'للمحل بس',
      }),
    );
    const [tag] = await liveTagsOf(item);
    expect(tag?.id).not.toBe(shops);
    expect(tag).toMatchObject({ workspace_id: office() });
  });

  test('more than five items wait for the owner', async () => {
    const handles = memoryHandleMap();
    const ids: string[] = [];
    for (let n = 0; n < 6; n += 1) ids.push(await handles.issue('item', await itemOf(office())));
    const card = held(await run(handles, 'tags__apply', { item_ids: ids, tag: 'كتير' }));
    expect(card).toMatchObject({ risk: 'bulk', escalations: ['bulk'] });
    expect(await read((tx) => tx.select().from(tags).where(eq(tags.name, 'كتير')))).toEqual([]);
  });

  test('removing a tag that is not there is not found', async () => {
    const handles = memoryHandleMap();
    const outcome = await run(handles, 'tags__remove', {
      item_ids: [await handles.issue('item', await itemOf(office()))],
      tag: 'مش موجود',
    });
    expect(outcome).toMatchObject({
      status: 'failed',
      error: { code: 'not_found', fields: ['tag'] },
    });
  });
});

describe('[T4.2-11] items.set_status', () => {
  test('sets the status of each item in one action group; done sets completed_at', async () => {
    const ids = [await itemOf(office()), await itemOf(office())];
    const handles = memoryHandleMap();
    const I = [
      await handles.issue('item', ids[0] ?? ''),
      await handles.issue('item', ids[1] ?? ''),
    ];
    const outcome = executed(
      await run(handles, 'items__set_status', { item_ids: I, status: 'done' }),
    );
    expect(outcome.result).toEqual({ status: 'done', changed: I, unchanged: [] });
    const rows = await itemRows(ids);
    expect(rows.map((row) => [row.status, row.completed_at?.toISOString()])).toEqual([
      ['done', now.toISOString()],
      ['done', now.toISOString()],
    ]);
    expect(await groupsOf(outcome.toolCallId)).toHaveLength(1);
  });

  test('[F4.2-AC2] one transition the status machine refuses writes nothing for any item', async () => {
    const task = await itemOf(office());
    const note = await itemOf(office(), { type: 'note' });
    const handles = memoryHandleMap();
    const outcome = await run(handles, 'items__set_status', {
      item_ids: [await handles.issue('item', task), await handles.issue('item', note)],
      status: 'waiting',
    });
    expect(outcome).toMatchObject({ status: 'failed', error: { code: 'refused' } });
    expect(outcome.status === 'failed' && outcome.error.fields?.[0]).toBe('E_STATUS_TRANSITION');
    expect((await itemRows([task, note])).map((row) => row.status).sort()).toEqual([null, 'todo']);
    expect(await groupsOf(outcome.toolCallId)).toEqual([]);
  });

  test('six items wait for the owner as bulk, and change once approved', async () => {
    const handles = memoryHandleMap();
    const ids: string[] = [];
    for (let n = 0; n < 6; n += 1) ids.push(await itemOf(office()));
    const args = {
      item_ids: await Promise.all(ids.map((id) => handles.issue('item', id))),
      status: 'in_progress',
    };
    const call = callOf('items__set_status', args);
    const card = held(await executeToolCall(call, turnOf(handles), deps));
    expect(card).toMatchObject({
      risk: 'bulk',
      escalations: ['bulk'],
      preview: {
        en: 'en:tools.items.set_status{"count":6,"status":"en:items.status_in_progress"}',
      },
    });
    expect((await itemRows(ids)).every((row) => row.status === 'todo')).toBe(true);
    executed(await executeToolCall(call, turnOf(handles, { approval: approvalOf(card) }), deps));
    expect((await itemRows(ids)).every((row) => row.status === 'in_progress')).toBe(true);
  });
});

describe('[T4.2-11] another tenant’s rows are not found', () => {
  test('for every tool, and nothing changes', async () => {
    const theirs = await projectOf(office(other), { tasks: 1, scope: other, name: 'بتاعهم' });
    const [theirItem = ''] = theirs.taskIds;
    const handles = memoryHandleMap();
    const J = await handles.issue('project', theirs.id);
    const I = await handles.issue('item', theirItem);
    const W = await handles.issue('workspace', shop());
    const calls: [string, unknown][] = [
      [
        'projects__update',
        { project_id: J, name: 'مسروق', description: null, target_date: null, status: null },
      ],
      ['projects__move', { project_id: J, workspace_id: W }],
      ['tags__apply', { item_ids: [I], tag: 'مسروق' }],
      ['tags__remove', { item_ids: [I], tag: 'مسروق' }],
      ['items__set_status', { item_ids: [I], status: 'done' }],
    ];
    for (const [name, args] of calls) {
      expect(await run(handles, name, args), name).toMatchObject({
        status: 'failed',
        error: { code: 'not_found' },
      });
    }
    const listed = executed(
      await run(handles, 'projects__list', { workspace_id: null, statuses: null }),
    );
    expect(JSON.stringify(listed.result)).not.toContain(theirs.id);
    const [row] = await read(
      (tx) => tx.select().from(projects).where(eq(projects.id, theirs.id)),
      other,
    );
    expect(row).toMatchObject({
      workspace_id: office(other),
      name: 'بتاعهم',
    });
    const [item] = await read(
      (tx) => tx.select().from(items).where(eq(items.id, theirItem)),
      other,
    );
    expect(item).toMatchObject({ status: 'todo' });
  });
});
