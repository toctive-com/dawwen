// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabase, type Database, migrate, schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { readTenantOverride } from '../registry/tenant.js';
import type { CatalogModel } from '../registry/types.js';
import { startCatalogCache } from './cache.js';
import { readCatalog, readSnapshot, seedCatalog, syncCatalog } from './store.js';

const { takenAt, models } = readSnapshot();
const [A, B, USER] = [testId(1), testId(2), testId(3)];
const at = (hours: number) => new Date(Date.parse(takenAt) + hours * 3_600_000);

let postgres: TestPostgres;
let owner: pg.Client;
let urls: Awaited<ReturnType<TestPostgres['createDatabase']>>;
let app: Database;
let ops: Database;
beforeAll(async () => {
  postgres = await startPostgres();
  urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  const options = { max: 2, onError: () => undefined };
  app = createDatabase(urls.appUrl, options);
  ops = createDatabase(urls.opsUrl, options);
}, 120_000);
afterAll(async () => {
  await Promise.all([app.close(), ops.close(), owner.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);

const sync = (hours: number, list: readonly CatalogModel[]) =>
  syncCatalog(ops, { now: at(hours), fetchModels: () => Promise.resolve([...list]) });

// Two full loads of the catalog: about 2 s alone, but more than 5 s on a busy CI runner.
test('the catalog of the release can be loaded again and again', { timeout: 30_000 }, async () => {
  await seedCatalog(urls.ownerUrl);
  await seedCatalog(urls.ownerUrl);
  expect([...(await readCatalog(app)).values()].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(
    models,
  );
});

test(
  'a sync updates, adds and deprecates, and an older release does not undo it',
  { timeout: 30_000 },
  async () => {
    const [first, second, ...others] = models as [CatalogModel, CatalogModel, ...CatalogModel[]];
    const added = { ...first, id: 'new/model' };
    const changed = { ...second, price: { prompt: '1', completion: '2' }, hasZdr: !second.hasZdr };
    await sync(1, [changed, added, ...others]);
    await seedCatalog(urls.ownerUrl);

    const catalog = await readCatalog(app);
    expect(catalog.size).toBe(models.length + 1);
    expect(catalog.get(first.id)).toEqual({ ...first, deprecated: true });
    expect(catalog.get(second.id)).toEqual(changed);
    expect(catalog.get('new/model')).toEqual(added);
    const { rows } = await owner.query(
      `SELECT first_seen, last_seen FROM ai_model_catalog WHERE model_id = $1`,
      [second.id],
    );
    expect(rows).toEqual([{ first_seen: at(0), last_seen: at(1) }]);

    await sync(2, [first, changed, added, ...others]);
    expect((await readCatalog(app)).get(first.id)).toEqual(first);
  },
);

test('a list that is far too short changes nothing', async () => {
  await expect(sync(3, models.slice(0, 5))).rejects.toThrow('OpenRouter lists 5 models');
  await expect(sync(3, [])).rejects.toThrow('OpenRouter lists 0 models');
  expect([...(await readCatalog(app)).values()].some(({ deprecated }) => deprecated)).toBe(false);
});

test('a running process sees a change without a restart', async () => {
  const onError = vi.fn();
  const cache = await startCatalogCache(app, urls.appUrl, onError);
  expect(cache.current().has('later/model')).toBe(false);
  const all = [...cache.current().values()];
  await sync(4, [...all, { ...(all[0] as CatalogModel), id: 'later/model' }]);
  await vi.waitFor(() => expect(cache.current().has('later/model')).toBe(true));
  await cache.stop();
  expect(onError).not.toHaveBeenCalled();
});

test('a failed read is reported, and the last catalog stays until the next one', async () => {
  const onError = vi.fn();
  let down = false;
  const db: Database = {
    ...app,
    withTenant: (scope, work) =>
      down ? Promise.reject(new Error('down')) : app.withTenant(scope, work),
  };
  const cache = await startCatalogCache(db, urls.appUrl, onError);
  const before = cache.current();
  down = true;
  const all = [...before.values(), { ...(models[0] as CatalogModel), id: 'last/model' }];
  await sync(5, all);
  await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(new Error('down')));
  expect(cache.current().size).toBe(before.size);
  down = false;
  await sync(6, all);
  await vi.waitFor(() => expect(cache.current().has('last/model')).toBe(true));
  await cache.stop();
});

test('a tenant reads only its own choice for a task', async () => {
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [A, B]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'mona@example.com', 'منى', 'ar', 'Africa/Cairo', 'owner')`,
    [USER, A],
  );
  await app.withTenant({ tenantId: A }, (tx) =>
    tx.insert(schema.ai_task_config).values({
      id: testId(4),
      tenant_id: A,
      task_key: 'plan.daily',
      primary_model: 'x/y',
      params: { reasoning: 'a lot' },
      max_cost_usd: 0.25,
      updated_by: USER,
    }),
  );
  const read = (tenantId: string, key: 'plan.daily' | 'close.day') =>
    app.withTenant({ tenantId }, (tx) => readTenantOverride(tx, key));
  expect(await read(A, 'plan.daily')).toEqual({
    override: { primary: 'x/y', maxCostUsd: 0.25, enabled: true },
    ignored: ['params'],
  });
  expect(await read(A, 'close.day')).toBeUndefined();
  expect(await read(B, 'plan.daily')).toBeUndefined();
});
