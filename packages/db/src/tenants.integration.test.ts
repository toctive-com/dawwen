// SPDX-License-Identifier: AGPL-3.0-only
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createAuthDatabase, createDatabase, type Database, DatabaseError } from './database.js';
import { migrate } from './migrate.js';
import { tenants } from './schema/index.js';
import { seed } from './seed.js';
import { assertSyntheticTenants, spendTenants, SyntheticTenantError } from './tenants.js';

const [REAL, SYNTHETIC, OTHER_REAL] = [testId(1), testId(2), testId(3)] as const;
const SEED_TENANT = '01900000-0000-7000-9000-000000000001';

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
let ops: Database;
let authUrl: string;
let ownerUrl: string;
beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  ({ authUrl, ownerUrl } = urls);
  await migrate(ownerUrl);
  await seed(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await drizzle(owner)
    .insert(tenants)
    .values([
      { id: REAL, name: 'real' },
      { id: SYNTHETIC, name: 'probe', synthetic: true },
      { id: OTHER_REAL, name: 'other' },
    ]);
  const options = { max: 1, onError: () => undefined };
  app = createDatabase(urls.appUrl, options);
  ops = createDatabase(urls.opsUrl, options);
}, 120_000);
afterAll(async () => {
  await Promise.all([app.close(), ops.close(), owner.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );

test('the sample data is a synthetic tenant', async () => {
  const { rows } = await owner.query<{ synthetic: boolean }>(
    'SELECT synthetic FROM tenants WHERE id = $1',
    [SEED_TENANT],
  );
  expect(rows).toEqual([{ synthetic: true }]);
});

test('usage, costs and budgets of real tenants leave out the synthetic and the system tenants', async () => {
  expect(await spendTenants(ops, 'ai')).toEqual([REAL, OTHER_REAL].sort());
  expect(await spendTenants(ops, 'whatsapp')).toEqual([REAL, OTHER_REAL].sort());
});

test('the ops spend reads only the synthetic tenants', async () => {
  expect(await spendTenants(ops, 'ops')).toEqual([SEED_TENANT, SYNTHETIC].sort());
});

test('fixture recording accepts synthetic tenants only', async () => {
  await expect(assertSyntheticTenants(app, [SYNTHETIC, SEED_TENANT])).resolves.toBeUndefined();
  const error = await failure(assertSyntheticTenants(app, [SYNTHETIC, REAL, testId(99)]));
  expect(error).toBeInstanceOf(SyntheticTenantError);
  expect((error as SyntheticTenantError).tenantIds).toEqual([REAL, testId(99)]);
  await expect(assertSyntheticTenants(ops, [OTHER_REAL])).rejects.toThrow(SyntheticTenantError);
  await expect(assertSyntheticTenants(app, [])).rejects.toThrow(TypeError);
});

test('a tenant never becomes synthetic, nor stops being synthetic', async () => {
  for (const [tenantId, synthetic] of [
    [REAL, true],
    [SYNTHETIC, false],
  ] as const) {
    const error = await failure(
      app.withTenant({ tenantId }, (tx) =>
        tx.execute(sql`UPDATE tenants SET synthetic = ${synthetic} WHERE id = ${tenantId}`),
      ),
    );
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error).toMatchObject({ constraint: 'tenants_synthetic_fixed' });
  }
  // Not even the owner of the schema; other columns still change.
  await expect(
    owner.query('UPDATE tenants SET synthetic = false WHERE id = $1', [SEED_TENANT]),
  ).rejects.toMatchObject({ constraint: 'tenants_synthetic_fixed' });
  await app.withTenant({ tenantId: SYNTHETIC }, (tx) =>
    tx.execute(sql`UPDATE tenants SET name = 'probe 2' WHERE id = ${SYNTHETIC}`),
  );
});

test('sign-up cannot create a synthetic tenant', async () => {
  const auth = createAuthDatabase(authUrl, { max: 1, onError: () => undefined });
  try {
    const insert = (id: string, synthetic: boolean) =>
      auth.withTenant({ tenantId: id }, (tx) =>
        tx.insert(tenants).values({ id, name: 'signup', synthetic }),
      );
    await expect(insert(testId(20), true)).rejects.toMatchObject({
      constraint: 'tenants_synthetic_by_owner',
    });
    await expect(insert(testId(21), false)).resolves.toBeDefined();
  } finally {
    await auth.close();
  }
});

// Last: it replaces the sample data by a real tenant with the same id.
test('the sample data never goes into a tenant that is not synthetic', async () => {
  // Children before parents: the sample data has items, tags and projects in its workspaces.
  for (const table of [
    'user_settings',
    'entity_aliases',
    'item_tags',
    'item_people',
    'item_postponements',
    'item_field_locks',
    'items',
    'tags',
    'projects',
    'project_groups',
    'workspaces',
  ]) {
    await owner.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [SEED_TENANT]);
  }
  await owner.query('DELETE FROM users WHERE tenant_id = $1', [SEED_TENANT]);
  await owner.query('DELETE FROM tenants WHERE id = $1', [SEED_TENANT]);
  await owner.query("INSERT INTO tenants (id, name) VALUES ($1, 'real')", [SEED_TENANT]);
  await expect(seed(ownerUrl)).rejects.toThrow('is not synthetic');
});
