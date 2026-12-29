// SPDX-License-Identifier: AGPL-3.0-only
// A split or a merge of items while another transaction merges or deletes one of their tags (T2.5-06): the item command
// waits for the lock of the tag, and links only tags that are live when it goes on.
import {
  type AnyCommand,
  deleteTag,
  executeCommand,
  itemTagId,
  mergeItems,
  mergeTag,
  splitItem,
  type Repo,
  updateTag,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database, type Transaction } from '../database.js';
import { migrate } from '../migrate.js';
import { item_tags, tenants, user_settings, users } from '../schema/index.js';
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

test('a merge of items and a rename of their tag, at once, do not deadlock: the merge waits for the tag', async () => {
  // Every command locks a tag before an item. Once a rename re-indexes the items of its tag (server search, F3.5), a
  // merge that took the items first would deadlock with it (40P01).
  const { t, a, k } = await given();
  await race(
    (tx) => run(tx, updateTag, { id: t, patch: { name: `مورد جديد ${t}` } }),
    () => db.withTenant(session, (tx) => run(tx, mergeItems, { id: k, from: [a] })),
  );
  expect(await tagsOf(k)).toEqual([t]);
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
