// SPDX-License-Identifier: AGPL-3.0-only
// Subtasks under concurrency (T4.2-05, F4.2 Behavior 6): two moves that together would make a cycle or nest deeper than
// `ITEM_DEPTH_MAX`, a new subtask in a tree that moves, and the completion of a tree that gets a subtask meanwhile. Each
// pair holds a row in common, so the second waits for the first and then decides on what the first left: the depth
// rule holds after both, and none of them deadlocks.
import {
  type AnyCommand,
  CommandError,
  completeTask,
  createSubtask,
  moveProject,
  setParent,
  updateItem,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database, type Transaction } from '../database.js';
import { migrate } from '../migrate.js';
import { items, tenants, user_settings, users } from '../schema/index.js';
import { createRepo } from './repo.js';
import { type CommandOrigin, runCommand } from './run.js';

const session = { tenantId: testId(1), userId: testId(11) };
const origin: CommandOrigin = {
  source: 'ui',
  actor: { kind: 'user', user_id: session.userId, device_id: testId(31) },
  ref: { command_id: testId(41) },
};

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let count = 2000;
/** Ids in the order they are made, so a test knows which of two rows has the lower id. */
const newId = () => testId(count++);

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [session.tenantId]);
  const all = drizzle(owner);
  await all.insert(tenants).values({ id: session.tenantId, name: 'x' });
  const common = { tenant_id: session.tenantId, locale: 'ar', timezone: 'Africa/Cairo' } as const;
  await all.insert(users).values({
    ...common,
    id: session.userId,
    email: 'a@example.com',
    display_name: 'x',
    role: 'owner',
  });
  await all.insert(user_settings).values({ ...common, id: testId(21), user_id: session.userId });
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const run = (tx: Transaction, command: AnyCommand, args: unknown) =>
  runCommand(tx, command, args, { session, origin, now: new Date(), newId });
const runAlone = (command: AnyCommand, args: unknown) =>
  db.withTenant(session, (tx) => run(tx, command, args));

/**
 * A workspace and tasks in it, made in the order given: `[name, parent name]`. Returns their ids by name. With
 * `project`, every task is in one project of the workspace.
 */
async function tree(rows: readonly (readonly [string, string | null])[], project = false) {
  const workspace = newId();
  const projectId = project ? newId() : null;
  const ids: Record<string, string> = {};
  for (const [name] of rows) ids[name] = newId();
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    await repo.insert('workspaces', {
      id: workspace,
      name: `Tree ${workspace}`,
      kind: 'business',
      sort_key: 'a0',
    });
    if (projectId !== null) {
      await repo.insert('projects', {
        id: projectId,
        workspace_id: workspace,
        name: `فرع ${projectId}`,
        sort_key: 'a0',
      });
    }
    for (const [name, parent] of rows) {
      await repo.insert('items', {
        id: ids[name] ?? '',
        workspace_id: workspace,
        project_id: projectId,
        parent_item_id: parent === null ? null : (ids[parent] ?? null),
        type: 'task',
        status: 'todo',
        title: `مهمة ${name}`,
        sort_key: 'a0',
      });
    }
  });
  return { ids: (name: string) => ids[name] ?? '', workspace, project: projectId };
}

const itemRow = (id: string) =>
  db.withTenant(session, async (tx) => {
    const [row] = await tx.select().from(items).where(eq(items.id, id));
    return row;
  });

/** How many levels each item is under its top item, from the rows as they are now; throws on a cycle. */
async function depths(ids: readonly string[]): Promise<number[]> {
  return Promise.all(
    ids.map(async (id) => {
      const seen = new Set<string>();
      let row = await itemRow(id);
      while (row?.parent_item_id) {
        if (seen.has(row.id)) throw new Error(`a cycle through ${id}`);
        seen.add(row.id);
        row = await itemRow(row.parent_item_id);
      }
      return seen.size;
    }),
  );
}

/** Resolves once some backend waits for a lock that the backend `pid` holds; fails after `ms`. */
async function blockedBehind(pid: number, ms = 20_000): Promise<void> {
  const until = Date.now() + ms;
  for (;;) {
    const { rows } = await owner.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND $1 = ANY(pg_blocking_pids(pid))',
      [pid],
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    if (Date.now() > until) throw new Error(`nothing waited behind backend ${pid} within ${ms} ms`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/**
 * Runs `first` in a transaction that stays open until `second`, started meanwhile in another one, waits for a lock that
 * `first` holds (as Postgres reports it, not after a fixed sleep: on a busy runner `second` could otherwise still be
 * reading its rows when `first` commits, and decide on what `first` left without ever waiting); then commits `first`,
 * and returns how `second` ended.
 */
async function race(
  first: (tx: Transaction) => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<unknown> {
  let started!: (pid: number) => void;
  const ready = new Promise<number>((resolve) => (started = resolve));
  let release!: () => void;
  const open = new Promise<void>((resolve) => (release = resolve));
  const one = db.withTenant(session, async (tx) => {
    await first(tx);
    const [row] = (await tx.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`)).rows;
    started(Number(row?.pid));
    await open;
  });
  const pid = await ready;
  let finished = false;
  const two = second().then(
    () => undefined,
    (error: unknown) => error,
  );
  void two.finally(() => (finished = true));
  await blockedBehind(pid);
  // It waits for a lock that the first one holds.
  expect(finished).toBe(false);
  release();
  await one;
  return two;
}

const codeOf = (error: unknown) =>
  error instanceof CommandError ? [error.code, ...error.fields] : error;

test('[F4.2] two moves that together would make a cycle: the second waits, and is refused', async () => {
  // A ← B and C ← D. Alone, A under D and C under B are each fine; together they would make A → D → C → B → A. The first
  // holds A and C (D's chain), the second needs A and C too (B's chain and its item).
  const { ids } = await tree([
    ['A', null],
    ['B', 'A'],
    ['C', null],
    ['D', 'C'],
  ]);
  const second = await race(
    (tx) => run(tx, setParent, { id: ids('A'), parent_item_id: ids('D') }),
    () => runAlone(setParent, { id: ids('C'), parent_item_id: ids('B') }),
  );
  // B's chain grew under it while it waited: refused as a row that changed, then as a cycle when sent again.
  expect(codeOf(second)).toEqual(['E_NOT_FOUND', 'parent_item_id']);
  await expect(
    runAlone(setParent, { id: ids('C'), parent_item_id: ids('B') }),
  ).rejects.toMatchObject({ code: 'E_ITEM_PARENT', fields: ['parent_item_id', 'cycle'] });
  expect(await depths(['A', 'B', 'C', 'D'].map(ids))).toEqual([2, 3, 0, 1]);
});

test('[F4.2] two moves that together would nest too deep: the second waits, and is refused for the depth', async () => {
  // A ← B, C ← D, E. C under B puts D at level 3; A under E then would put D at level 4. Both hold A.
  const { ids } = await tree([
    ['A', null],
    ['B', 'A'],
    ['C', null],
    ['D', 'C'],
    ['E', null],
  ]);
  const second = await race(
    (tx) => run(tx, setParent, { id: ids('C'), parent_item_id: ids('B') }),
    () => runAlone(setParent, { id: ids('A'), parent_item_id: ids('E') }),
  );
  expect(codeOf(second)).toEqual(['E_ITEM_PARENT', 'parent_item_id', 'depth']);
  expect(await depths(['A', 'B', 'C', 'D', 'E'].map(ids))).toEqual([0, 1, 2, 3, 0]);
});

test('[F4.2] a new subtask in a tree, then a move of the tree that would put it too deep: the move is refused', async () => {
  // A ← B and E ← F. A subtask under B is at level 2; A under F would put it at level 4. Both hold A.
  const { ids } = await tree([
    ['A', null],
    ['B', 'A'],
    ['E', null],
    ['F', 'E'],
  ]);
  const subtask = newId();
  const second = await race(
    (tx) =>
      run(tx, createSubtask, {
        id: subtask,
        parent_item_id: ids('B'),
        title: 'جزء',
        sort_key: 'a1',
      }),
    () => runAlone(setParent, { id: ids('A'), parent_item_id: ids('F') }),
  );
  expect(codeOf(second)).toEqual(['E_ITEM_PARENT', 'parent_item_id', 'depth']);
  expect(await depths([ids('A'), subtask])).toEqual([0, 2]);
});

test('[F4.2] a move of a tree, then a new subtask in it that would be too deep: the subtask is refused', async () => {
  const { ids } = await tree([
    ['A', null],
    ['B', 'A'],
    ['E', null],
    ['F', 'E'],
  ]);
  const subtask = newId();
  const second = await race(
    (tx) => run(tx, setParent, { id: ids('A'), parent_item_id: ids('F') }),
    () =>
      runAlone(createSubtask, {
        id: subtask,
        parent_item_id: ids('B'),
        title: 'جزء',
        sort_key: 'a1',
      }),
  );
  // B's chain grew under it while it waited; sent again, it is refused for the depth.
  expect(codeOf(second)).toEqual(['E_NOT_FOUND', 'parent_item_id']);
  await expect(
    runAlone(createSubtask, {
      id: subtask,
      parent_item_id: ids('B'),
      title: 'جزء',
      sort_key: 'a1',
    }),
  ).rejects.toMatchObject({ code: 'E_ITEM_PARENT', fields: ['parent_item_id', 'depth'] });
  expect(await itemRow(subtask)).toBeUndefined();
  expect(await depths(['A', 'B'].map(ids))).toEqual([2, 3]);
});

test('[F4.2-AC10] a move under a parent and "complete the rest" of it, at once: the moved task is completed too', async () => {
  // The move holds P (Y's new parent's chain) and Y; the completion of P's tree waits for P, then reads the tree again,
  // finds Y, of a higher id than all it holds, and locks and completes it. No open task is left under a tree that the
  // owner asked to complete.
  const { ids } = await tree([
    ['P', null],
    ['X', 'P'],
    ['Y', null],
  ]);
  const second = await race(
    (tx) => run(tx, setParent, { id: ids('Y'), parent_item_id: ids('P') }),
    () => runAlone(completeTask, { id: ids('P'), subtasks: true }),
  );
  expect(second).toBeUndefined();
  for (const name of ['P', 'X', 'Y']) expect((await itemRow(ids(name)))?.status).toBe('done');
});

test('[F4.2-AC10] "complete the rest", then a move out of the tree: the move waits and takes a done task away', async () => {
  const { ids } = await tree([
    ['P', null],
    ['X', 'P'],
  ]);
  const second = await race(
    (tx) => run(tx, completeTask, { id: ids('P'), subtasks: true }),
    () => runAlone(setParent, { id: ids('X'), parent_item_id: null }),
  );
  expect(second).toBeUndefined();
  expect(await itemRow(ids('X'))).toMatchObject({ status: 'done', parent_item_id: null });
});

/**
 * Runs `work` in a transaction that stays open, holding the locks it took, until `release` is called. `ready` resolves
 * once `work` is done.
 */
function hold(work: (tx: Transaction) => Promise<unknown>) {
  let release!: () => void;
  const open = new Promise<void>((resolve) => (release = resolve));
  let started!: () => void;
  const ready = new Promise<void>((resolve) => (started = resolve));
  const done = db.withTenant(session, async (tx) => {
    await work(tx);
    started();
    await open;
  });
  return { ready, release, done };
}

/** Starts `command` alone and settles with undefined, or with what refused it. */
const settle = (command: AnyCommand, args: unknown) =>
  runAlone(command, args).then(
    () => undefined,
    (error: unknown) => error,
  );

const pause = () => new Promise((resolve) => setTimeout(resolve, 300));

test('[F4.2] a new subtask waiting for its parent and a move of the parent’s project: no deadlock, the subtask moves too', async () => {
  // Another command holds P. The new subtask locks the project, then waits for P. The move of the project starts now:
  // it waits for the project, which the subtask holds. Had the subtask locked the project after P, the move would hold
  // the project and wait for P, and the subtask would hold P and wait for the project (40P01).
  const { ids, project } = await tree([['P', null]], true);
  const to = newId();
  await db.withTenant(session, (tx) =>
    createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId }).insert(
      'workspaces',
      { id: to, name: `Tree ${to}`, kind: 'business', sort_key: 'a0' },
    ),
  );
  const holder = hold((tx) =>
    run(tx, updateItem, { id: ids('P'), patch: { title: 'افتح الفرع' } }),
  );
  await holder.ready;
  const subtask = newId();
  const created = settle(createSubtask, {
    id: subtask,
    parent_item_id: ids('P'),
    title: 'جزء',
    sort_key: 'a1',
  });
  await pause();
  const moved = settle(moveProject, { id: project, workspace_id: to });
  await pause();
  holder.release();
  await holder.done;
  expect(await created).toBeUndefined();
  expect(await moved).toBeUndefined();
  expect(await itemRow(subtask)).toMatchObject({
    project_id: project,
    workspace_id: to,
    parent_item_id: ids('P'),
  });
});

test('[F4.2-AC10] "complete the rest" refuses a subtask of a lower id that arrived meanwhile, and does not deadlock', async () => {
  // Y < P < X < Z. A move puts Y under P while "complete the rest" of P waits for P; then the completion holds P and
  // waits for X (held by an edit); a move of Z under Y holds Y and waits for P. When X is free, the completion finds Y
  // under P, of a lower id than what it holds: it refuses instead of waiting for Y, which would close the circle.
  const { ids } = await tree([
    ['Y', null],
    ['P', null],
    ['X', 'P'],
    ['Z', null],
  ]);
  const move = hold((tx) => run(tx, setParent, { id: ids('Y'), parent_item_id: ids('P') }));
  await move.ready;
  const edit = hold((tx) => run(tx, updateItem, { id: ids('X'), patch: { title: 'تاني' } }));
  await edit.ready;
  const completed = settle(completeTask, { id: ids('P'), subtasks: true });
  await pause();
  move.release();
  await move.done;
  await pause();
  const under = settle(setParent, { id: ids('Z'), parent_item_id: ids('Y') });
  await pause();
  edit.release();
  await edit.done;
  expect(codeOf(await completed)).toEqual(['E_NOT_FOUND', 'id']);
  expect(await under).toBeUndefined();
  for (const name of ['P', 'X', 'Y', 'Z']) expect((await itemRow(ids(name)))?.status).toBe('todo');
  expect(await depths(['Y', 'Z'].map(ids))).toEqual([1, 2]);
});
