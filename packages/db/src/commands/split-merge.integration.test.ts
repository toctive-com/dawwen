// SPDX-License-Identifier: AGPL-3.0-only
// A split or a merge of items while another transaction merges, deletes or renames one of their tags, or moves their
// project (T2.5-06): the item command waits for the lock of the tag, and links only tags that are live when it goes on;
// none of them deadlocks. And the search index of the items they write is right after the commit (F3.5).
import {
  type AnyCommand,
  applyTag,
  CommandError,
  deleteProject,
  deleteTag,
  executeCommand,
  itemTagId,
  mergeItems,
  mergeTag,
  moveProject,
  queryKeys,
  restoreProject,
  splitItem,
  type Repo,
  updateTag,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database, type Transaction } from '../database.js';
import { migrate } from '../migrate.js';
import { item_tags, items, tenants, user_settings, users } from '../schema/index.js';
import { searchQuery } from '../search.js';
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
let count = 1000;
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

/**
 * A workspace with the tags T and U, an item A with a live link to T and a removed link to U, and an item K without
 * tags: the situation where a merge of T into U makes the link of A to U live again.
 */
async function given() {
  const [workspace, t, u, a, k] = [newId(), newId(), newId(), newId(), newId()];
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    await repo.insert('workspaces', {
      id: workspace,
      name: `Race ${workspace}`,
      kind: 'business',
      sort_key: 'a0',
    });
    for (const [id, name] of [
      [t, 'موردين'],
      [u, 'الموردين'],
    ] as const) {
      await repo.insert('tags', { id, workspace_id: workspace, name: `${name} ${workspace}` });
    }
    for (const id of [a, k]) {
      await repo.insert('items', {
        id,
        workspace_id: workspace,
        type: 'note',
        title: 'كلم حسن',
        sort_key: 'a0',
      });
    }
    await repo.insert('item_tags', {
      id: itemTagId(session.tenantId, a, t),
      item_id: a,
      tag_id: t,
    });
    await repo.insert('item_tags', {
      id: itemTagId(session.tenantId, a, u),
      item_id: a,
      tag_id: u,
      deleted_at: '2026-12-18T08:00:00.000Z',
    });
  });
  return { t, u, a, k };
}

/** The live tags of an item. */
const tagsOf = (item: string) =>
  db.withTenant(session, async (tx) =>
    (
      await tx
        .select({ tag: item_tags.tag_id })
        .from(item_tags)
        .where(and(eq(item_tags.item_id, item), isNull(item_tags.deleted_at)))
    )
      .map(({ tag }) => tag)
      .sort(),
  );

/**
 * Runs `first` in a transaction that stays open until `second`, started meanwhile in another one, has had the time to
 * reach the lock that `first` holds; then commits `first`, and waits for `second`.
 */
async function race(first: (tx: Transaction) => Promise<unknown>, second: () => Promise<unknown>) {
  let started!: () => void;
  const ready = new Promise<void>((resolve) => (started = resolve));
  let release!: () => void;
  const open = new Promise<void>((resolve) => (release = resolve));
  const one = db.withTenant(session, async (tx) => {
    await first(tx);
    started();
    await open;
  });
  await ready;
  let finished = false;
  const two = second().finally(() => (finished = true));
  await new Promise((resolve) => setTimeout(resolve, 300));
  // It waits for the lock of the tag.
  expect(finished).toBe(false);
  release();
  await Promise.all([one, two]);
}

test('a merge of items waits for a merge of their tag, then links the tag that stays', async () => {
  const { t, u, a, k } = await given();
  await race(
    (tx) => run(tx, mergeTag, { id: t, into: u }),
    () => db.withTenant(session, (tx) => run(tx, mergeItems, { id: k, from: [a] })),
  );
  expect(await tagsOf(k)).toEqual([u]);
});

test('a split waits for a merge of its tag, then gives the new item the tag that stays', async () => {
  const { t, u, a } = await given();
  const part = newId();
  await race(
    (tx) => run(tx, mergeTag, { id: t, into: u }),
    () => db.withTenant(session, (tx) => run(tx, splitItem, { id: a, new_id: part, title: 'جزء' })),
  );
  expect(await tagsOf(part)).toEqual([u]);
});

test('a merge of items waits for a delete of their tag, and does not link it', async () => {
  const { t, a, k } = await given();
  await race(
    (tx) => run(tx, deleteTag, { id: t }),
    () => db.withTenant(session, (tx) => run(tx, mergeItems, { id: k, from: [a] })),
  );
  expect(await tagsOf(k)).toEqual([]);
});

/** Whether the item is found by every word of `search` (F3.5), as the server's search asks. */
const finds = (id: string, search: string) =>
  db.withTenant(session, async (tx) => {
    const [row] = await tx
      .select({
        hit: sql<boolean>`${items.search_norm} @@ ${searchQuery(queryKeys(search), '&')}::tsquery`,
      })
      .from(items)
      .where(eq(items.id, id));
    return row?.hit ?? false;
  });

test('a merge of items and a rename of their tag, at once: no deadlock, and the kept item is found by the new name', async () => {
  // The rename locks its tag and only marks the items of the tag for the index, which is rewritten after the commit:
  // it adds no lock of an item (F3.5). The merge waits for the tag, then gives it to the kept item, whose index is
  // rewritten after the merge commits, from the new name.
  const { t, a, k } = await given();
  await race(
    (tx) => run(tx, updateTag, { id: t, patch: { name: 'كراتين' } }),
    () => db.withTenant(session, (tx) => run(tx, mergeItems, { id: k, from: [a] })),
  );
  expect(await tagsOf(k)).toEqual([t]);
  expect(await finds(k, 'كراتين')).toBe(true);
});

test('after the commit, a split item is found by its words, and a kept item by the words of what was merged', async () => {
  const { a, k } = await given();
  const part = newId();
  await db.withTenant(session, (tx) =>
    run(tx, splitItem, {
      id: a,
      new_id: part,
      title: 'فاتورة الكهربا',
      rest: { title: 'كلم حسن' },
    }),
  );
  expect(await finds(part, 'الكهربا')).toBe(true);
  expect(await finds(a, 'الكهربا')).toBe(false);
  await db.withTenant(session, (tx) => run(tx, mergeItems, { id: k, from: [part] }));
  expect(await finds(k, 'فاتورة الكهربا')).toBe(true);
});

/** A workspace with two tags, the first of the lower id, and an item with both. */
async function givenTwoTags() {
  const [workspace, a] = [newId(), newId()];
  const [low = '', high = ''] = [newId(), newId()].sort();
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    await repo.insert('workspaces', {
      id: workspace,
      name: `Race ${workspace}`,
      kind: 'business',
      sort_key: 'a0',
    });
    await repo.insert('tags', { id: low, workspace_id: workspace, name: `موردين ${workspace}` });
    await repo.insert('tags', { id: high, workspace_id: workspace, name: `شحن ${workspace}` });
    await repo.insert('items', {
      id: a,
      workspace_id: workspace,
      type: 'note',
      title: 'كلم حسن',
      sort_key: 'a0',
    });
    for (const tag of [low, high]) {
      await repo.insert('item_tags', {
        id: itemTagId(session.tenantId, a, tag),
        item_id: a,
        tag_id: tag,
      });
    }
  });
  return { low, high, a };
}

test('a split and a merge of its tags into the tag of the lower id, at once, do not deadlock', async () => {
  // tags.merge locks both tags in the order of their ids, as a split does: had it locked the tag that goes first, the
  // split would hold the lower one and wait for it, while the merge waits for the lower one (40P01).
  const { low, high, a } = await givenTwoTags();
  let paused!: () => void;
  const atFirstLock = new Promise<void>((resolve) => (paused = resolve));
  let go!: () => void;
  const resume = new Promise<void>((resolve) => (go = resolve));
  const merge = db.withTenant(session, (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    let first = true;
    // Stops the merge right after its first lock of a tag, until the split waits for a lock too.
    const pausing: Repo = {
      ...repo,
      get: async (table, id, options) => {
        const row = await repo.get(table, id, options);
        if (first && table === 'tags' && options?.lock) {
          first = false;
          paused();
          await resume;
        }
        return row;
      },
    };
    return executeCommand(
      mergeTag,
      { id: high, into: low },
      { repo: pausing, session, now: new Date() },
    );
  });
  await atFirstLock;
  const part = newId();
  const split = db.withTenant(session, (tx) =>
    run(tx, splitItem, { id: a, new_id: part, title: 'جزء' }),
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  go();
  await Promise.all([merge, split]);
  expect(await tagsOf(part)).toEqual([low]);
});

/**
 * Runs `command` in a transaction of its own, whose Repo stops at the first call that `at` picks, until `go` is called.
 * `paused` settles when it stops there.
 */
function pausing(
  command: AnyCommand,
  args: unknown,
  at: (call: 'get' | 'insert', table: string, locks: boolean) => boolean,
) {
  let stopped!: () => void;
  const paused = new Promise<void>((resolve) => (stopped = resolve));
  let go!: () => void;
  const resume = new Promise<void>((resolve) => (go = resolve));
  let first = true;
  const stop = async (call: 'get' | 'insert', table: string, locks: boolean) => {
    if (first && at(call, table, locks)) {
      first = false;
      stopped();
      await resume;
    }
  };
  const done = db.withTenant(session, (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    const wrapped: Repo = {
      ...repo,
      get: async (table, id, options) => {
        const row = await repo.get(table, id, options);
        await stop('get', table, options?.lock === true);
        return row;
      },
      insert: async (table, row) => {
        await stop('insert', table, false);
        return repo.insert(table, row);
      },
    };
    return executeCommand(command, args as never, { repo: wrapped, session, now: new Date() });
  });
  return { done, paused, go };
}

/** Starts `second`, checks that it waits for a lock, then lets `first` go on, and waits for both. */
async function meanwhile(
  first: { done: Promise<unknown>; go: () => void },
  second: () => Promise<unknown>,
) {
  let finished = false;
  const two = second().finally(() => (finished = true));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(finished).toBe(false);
  first.go();
  await Promise.all([first.done, two]);
}

test('a split that holds a tag does not lock a tag of a lower id that its item got meanwhile', async () => {
  // The split holds the tag of the higher id and reads the links again; meanwhile the item gets the lower one, and a
  // merge of the lower one into the higher one locks the lower one and waits for the higher one. Had the split locked
  // the lower one now, out of the order of the ids, the two would wait for each other (40P01). It leaves it out.
  const { low, high, a } = await givenTwoTags();
  // The item has only the tag of the higher id.
  await db.withTenant(session, (tx) =>
    tx
      .update(item_tags)
      .set({ deleted_at: new Date('2026-12-18T08:00:00.000Z') })
      .where(eq(item_tags.id, itemTagId(session.tenantId, a, low))),
  );
  const part = newId();
  const split = pausing(
    splitItem,
    { id: a, new_id: part, title: 'جزء' },
    (call, table, locks) => call === 'get' && table === 'tags' && locks,
  );
  await split.paused;
  await db.withTenant(session, (tx) => run(tx, applyTag, { item_id: a, tag_id: low }));
  await meanwhile(split, () =>
    db.withTenant(session, (tx) => run(tx, mergeTag, { id: low, into: high })),
  );
  expect(await tagsOf(part)).toEqual([high]);
});

/** Two workspaces, a project in the first, and in it a parent item and its child, the parent of the lower id. */
async function givenProject() {
  const [from, to, project, parent, child] = [newId(), newId(), newId(), newId(), newId()];
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    for (const id of [from, to]) {
      await repo.insert('workspaces', { id, name: `Race ${id}`, kind: 'business', sort_key: 'a0' });
    }
    await repo.insert('projects', {
      id: project,
      workspace_id: from,
      name: `مشروع ${project}`,
      sort_key: 'a0',
    });
    for (const [id, parent_item_id] of [
      [parent, null],
      [child, parent],
    ] as const) {
      await repo.insert('items', {
        id,
        workspace_id: from,
        project_id: project,
        parent_item_id,
        type: 'note',
        title: 'لف المحلات',
        sort_key: 'a0',
      });
    }
  });
  return { to, project, parent, child };
}

const itemRow = (id: string) =>
  db.withTenant(session, async (tx) => {
    const [row] = await tx.select().from(items).where(eq(items.id, id));
    return row;
  });

test('a split and a move of its project, at once, do not deadlock, and the new item moves with the project', async () => {
  // The new item points at the project, so its insert needs a share lock of the project, which a move holds while it
  // waits for the items. The split locks the project before the item, as the move does, and the move waits for it.
  const { to, project, child } = await givenProject();
  const part = newId();
  const split = pausing(
    splitItem,
    { id: child, new_id: part, title: 'جزء' },
    (call, table) => call === 'insert' && table === 'items',
  );
  await split.paused;
  await meanwhile(split, () =>
    db.withTenant(session, (tx) => run(tx, moveProject, { id: project, workspace_id: to })),
  );
  expect(await itemRow(part)).toMatchObject({ project_id: project, workspace_id: to });
});

test('a split of a child and a merge of it into its parent, at once, do not deadlock', async () => {
  // The new item points at the parent, which the merge locks with the child, in the order of their ids. The split
  // locks the parent with the child in that order too, and the merge waits for it.
  const { parent, child } = await givenProject();
  const part = newId();
  const split = pausing(
    splitItem,
    { id: child, new_id: part, title: 'جزء' },
    (call, table) => call === 'insert' && table === 'items',
  );
  await split.paused;
  await meanwhile(split, () =>
    db.withTenant(session, (tx) => run(tx, mergeItems, { id: parent, from: [child] })),
  );
  expect(await itemRow(part)).toMatchObject({ parent_item_id: parent, deleted_at: null });
  expect((await itemRow(child))?.deleted_at).not.toBeNull();
});

test('a merge of items and a move of the project of the kept item, at once, do not deadlock', async () => {
  // The merge holds the tag, then both items, and stops at the link it gives the kept item. The move locks the project,
  // then waits for the kept item; once the merge commits, it reads the new link and takes the tag of the old workspace
  // off the moved item (F4.2 Behavior 5).
  const { to, project, parent: kept } = await givenProject();
  const [merged, tag] = [newId(), newId()];
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    const [row] = await repo.find('items', { id: kept });
    const workspace = row?.['workspace_id'] ?? null;
    await repo.insert('tags', { id: tag, workspace_id: workspace, name: `موردين ${tag}` });
    await repo.insert('items', {
      id: merged,
      workspace_id: workspace,
      type: 'note',
      title: 'كلم حسن',
      sort_key: 'a0',
    });
    await repo.insert('item_tags', {
      id: itemTagId(session.tenantId, merged, tag),
      item_id: merged,
      tag_id: tag,
    });
  });
  const merge = pausing(
    mergeItems,
    { id: kept, from: [merged] },
    (call, table, locks) => call === 'get' && table === 'item_tags' && locks,
  );
  await merge.paused;
  await meanwhile(merge, () =>
    db.withTenant(session, (tx) => run(tx, moveProject, { id: project, workspace_id: to })),
  );
  expect(await itemRow(kept)).toMatchObject({ project_id: project, workspace_id: to });
  expect(await tagsOf(kept)).toEqual([]);
  expect(await tagsOf(merged)).toEqual([tag]);
});

test('a split and a delete of the project of its item, at once, do not deadlock, and the new item leaves it too', async () => {
  // The delete locks the project, then takes its items out of it. The split holds the project before the item, so the
  // delete waits for it, then finds the new item in the project and takes it out as well.
  const { project, child } = await givenProject();
  const part = newId();
  const split = pausing(
    splitItem,
    { id: child, new_id: part, title: 'جزء' },
    (call, table) => call === 'insert' && table === 'items',
  );
  await split.paused;
  await meanwhile(split, () =>
    db.withTenant(session, (tx) => run(tx, deleteProject, { id: project })),
  );
  expect(await itemRow(part)).toMatchObject({ project_id: null, deleted_at: null });
  expect(await itemRow(child)).toMatchObject({ project_id: null });
});

test('a split whose item goes into a project before its lock refuses, and does not deadlock with a delete of it', async () => {
  // The split reads the item without a project; a restore puts it into one; the split locks the item and sees the
  // project, which it may not lock now that it holds the item: a delete of the project holds it and waits for the item
  // (40P01). It refuses, and the device sends it again.
  const [workspace, project, item] = [newId(), newId(), newId()];
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    await repo.insert('workspaces', {
      id: workspace,
      name: `Race ${workspace}`,
      kind: 'business',
      sort_key: 'a0',
    });
    await repo.insert('projects', {
      id: project,
      workspace_id: workspace,
      name: `مشروع ${project}`,
      sort_key: 'a0',
    });
    await repo.insert('items', {
      id: item,
      workspace_id: workspace,
      type: 'note',
      title: 'كلم حسن',
      sort_key: 'a0',
    });
  });
  // A gate stops the split at its read without a lock, another right after its lock of the item.
  const gate = () => {
    let reached!: () => void;
    let go!: () => void;
    return {
      reached: new Promise<void>((resolve) => (reached = resolve)),
      resume: new Promise<void>((resolve) => (go = resolve)),
      hit: () => reached(),
      go: () => go(),
    };
  };
  const [read, held] = [gate(), gate()];
  const split = db.withTenant(session, (tx) => {
    const repo = createRepo(tx, session.tenantId, { kind: 'user', user_id: session.userId });
    const stops = new Set<string>();
    const wrapped: Repo = {
      ...repo,
      get: async (table, id, options) => {
        const row = await repo.get(table, id, options);
        const at = table === 'items' ? (options?.lock ? held : read) : undefined;
        const key = options?.lock ? 'held' : 'read';
        if (at && !stops.has(key)) {
          stops.add(key);
          at.hit();
          await at.resume;
        }
        return row;
      },
    };
    return executeCommand(
      splitItem,
      { id: item, new_id: newId(), title: 'جزء' },
      { repo: wrapped, session, now: new Date() },
    );
  });
  const refused = expect(split).rejects.toEqual(new CommandError('E_NOT_FOUND', ['id']));
  await read.reached;
  await db.withTenant(session, (tx) =>
    run(tx, restoreProject, { id: project, item_ids: [item], only_items: true }),
  );
  read.go();
  await held.reached;
  await meanwhile({ done: refused, go: held.go }, () =>
    db.withTenant(session, (tx) => run(tx, deleteProject, { id: project })),
  );
  expect(await itemRow(item)).toMatchObject({ project_id: null });
});
