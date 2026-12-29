// SPDX-License-Identifier: AGPL-3.0-only
// The background sweep of `search_dirty` (02-architecture §2.1 *Text search*). The worker job is tested in apps/worker.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createRepo } from './commands/repo.js';
import { createDatabase, type Database } from './database.js';
import { migrate } from './migrate.js';
import { noteSearchSwept, searchBacklog, sweepSearchDirty } from './search-sweep.js';

const [A, B] = [testId(1), testId(2)];

const USER = testId(3);
const WORKSPACE = testId(4);

let postgres: TestPostgres;
let ownerUrl: string;
let owner: pg.Client;
let app: Database;
let ops: Database;

/** Marks of items that are gone, `minutes` ago: a rewrite finds no item and drops them. */
const mark = (tenant: string, items: string[], minutes: number) =>
  owner.query(
    `INSERT INTO search_dirty (tenant_id, item_id, created_at)
      SELECT $1, id, now() - make_interval(mins => $3) FROM unnest($2::uuid[]) AS id`,
    [tenant, items, minutes],
  );
const left = async (tenant: string) =>
  (
    await owner.query<{ item_id: string }>(
      `SELECT item_id FROM search_dirty WHERE tenant_id = $1 ORDER BY created_at, item_id`,
      [tenant],
    )
  ).rows.map((row) => row.item_id);

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  ownerUrl = urls.ownerUrl;
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 2, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [A, B]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'a@example.com', 'x', 'ar', 'Africa/Cairo', 'owner')`,
    [USER, A],
  );
  await withRepo((repo) =>
    repo.insert('workspaces', {
      id: WORKSPACE,
      name: 'المحل',
      kind: 'business',
      color: 'blue',
      icon: 'store',
      sort_key: 'a0',
    }),
  );
}, 120_000);

function withRepo<T>(work: (repo: ReturnType<typeof createRepo>) => Promise<T>) {
  return app.withTenant({ tenantId: A, userId: USER }, (tx) =>
    work(createRepo(tx, A, { kind: 'user', user_id: USER })),
  );
}

/** Items of tenant A; their own marks are rewritten after the commit. */
async function newItems(ids: string[]) {
  await withRepo(async (repo) => {
    for (const id of ids) {
      await repo.insert('items', {
        id,
        workspace_id: WORKSPACE,
        type: 'note',
        title: 'x',
        body: '',
        sort_key: 'a0',
      });
    }
  });
}
afterAll(async () => {
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);

test('dawwen_ops sees the backlog of every tenant, oldest first, and dawwen_app only its own', async () => {
  expect(await searchBacklog(ops)).toEqual([]);
  await mark(A, [testId(10), testId(10), testId(11)], 2);
  await mark(B, [testId(20)], 9);

  const backlog = await searchBacklog(ops);
  expect(backlog.map(({ tenantId, marks }) => [tenantId, marks])).toEqual([
    [B, 1],
    [A, 3],
  ]);
  expect(backlog[0]?.oldestSeconds).toBeGreaterThanOrEqual(9 * 60 - 1);
  expect(backlog[1]?.oldestSeconds).toBeLessThan(9 * 60);
  // The application never reads across tenants, not even ids.
  const seen = await app.withTenant({ tenantId: A }, (tx) =>
    tx.execute<{ tenant_id: string }>('SELECT DISTINCT tenant_id FROM search_dirty'),
  );
  expect(seen.rows).toEqual([{ tenant_id: A }]);
  await owner.query('DELETE FROM search_dirty');
});

test('sweeps one tenant in batches, oldest first, up to its limit', async () => {
  const items = Array.from({ length: 7 }, (_, index) => testId(100 + index));
  for (const [index, item] of items.entries()) await mark(A, [item], 60 - index);
  await mark(B, [testId(200)], 90);

  expect(await sweepSearchDirty(app, A, { limit: 5, batch: 2 })).toEqual({
    refreshed: 5,
    failed: 0,
  });
  expect(await left(A)).toEqual(items.slice(5));
  expect(await left(B)).toEqual([testId(200)]);

  expect(await sweepSearchDirty(app, A, { limit: 5, batch: 2 })).toEqual({
    refreshed: 2,
    failed: 0,
  });
  expect(await sweepSearchDirty(app, A, { limit: 5 })).toEqual({ refreshed: 0, failed: 0 });
  expect(await left(A)).toEqual([]);
  await owner.query('DELETE FROM search_dirty');
});

test('stops between items once its signal aborts, and leaves the other marks', async () => {
  const items = Array.from({ length: 6 }, (_, index) => testId(300 + index));
  for (const [index, item] of items.entries()) await mark(A, [item], 60 - index);
  const stop = new AbortController();
  let transactions = 0;
  // Aborts during the third rewrite, as a deadline or pg-boss's expiry would.
  const aborting: Database = {
    withTenant: (scope, work) => {
      transactions += 1;
      if (transactions === 4) stop.abort();
      return app.withTenant(scope, work);
    },
    close: () => Promise.resolve(),
  };

  expect(await sweepSearchDirty(aborting, A, { limit: 10, signal: stop.signal })).toEqual({
    refreshed: 3,
    failed: 0,
    stopped: 'aborted',
  });
  expect(await left(A)).toEqual(items.slice(3));
  await owner.query('DELETE FROM search_dirty');
});

test('leaves a tenant after lock timeouts in a row, keeping the marks of the held items', async () => {
  const held = [testId(400), testId(401), testId(402)];
  const free = testId(403);
  await newItems([...held, free]);
  for (const [index, item] of [...held, free].entries()) await mark(A, [item], 60 - index);
  const locker = new pg.Client({ connectionString: ownerUrl });
  await locker.connect();
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM items WHERE id = ANY($1) FOR UPDATE', [held]);
    const errors: Error[] = [];
    expect(
      await sweepSearchDirty(app, A, {
        limit: 10,
        lockTimeoutMs: 50,
        maxLockTimeouts: 2,
        onError: (error) => errors.push(error),
      }),
    ).toEqual({ refreshed: 0, failed: 2, stopped: 'locked' });
    expect(errors.map((error) => (error as { code?: string }).code)).toEqual(['55P03', '55P03']);
    // The free item waits for the next run, behind the held ones.
    expect(await left(A)).toEqual([...held, free]);
  } finally {
    await locker.query('ROLLBACK');
    await locker.end();
  }
  expect(await sweepSearchDirty(app, A, { limit: 10 })).toEqual({ refreshed: 4, failed: 0 });
  expect(await left(A)).toEqual([]);
});

test('serves the tenants a sweep served longest ago first, then the oldest mark', async () => {
  await mark(A, [testId(500)], 30);
  await mark(B, [testId(501)], 10);
  const order = async () => (await searchBacklog(ops)).map(({ tenantId }) => tenantId);
  expect(await order()).toEqual([A, B]);
  // A was served: B, never served, goes first although its mark is newer.
  await noteSearchSwept(app, A);
  expect(await order()).toEqual([B, A]);
  await noteSearchSwept(app, B);
  expect(await order()).toEqual([A, B]);
  // dawwen_app notes only its own tenant.
  const seen = await app.withTenant({ tenantId: A }, (tx) =>
    tx.execute<{ tenant_id: string }>('SELECT tenant_id FROM search_sweeps'),
  );
  expect(seen.rows).toEqual([{ tenant_id: A }]);
  await owner.query('DELETE FROM search_dirty; DELETE FROM search_sweeps');
});
