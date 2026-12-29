// SPDX-License-Identifier: AGPL-3.0-only
// The background sweep of `search_dirty` (02-architecture §2.1 *Text search*). The worker job is tested in apps/worker.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database } from './database.js';
import { migrate } from './migrate.js';
import { searchBacklog, sweepSearchDirty } from './search-sweep.js';

const [A, B] = [testId(1), testId(2)];

let postgres: TestPostgres;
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
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 2, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [A, B]);
}, 120_000);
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
