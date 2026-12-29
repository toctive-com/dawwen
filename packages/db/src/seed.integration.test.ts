// SPDX-License-Identifier: AGPL-3.0-only
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { startPostgres, type TestDatabase, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase } from './database.js';
import { migrate } from './migrate.js';
import {
  item_tags,
  items,
  projects,
  tags,
  tenants,
  user_settings,
  users,
  workspaces,
} from './schema/index.js';
import { seed } from './seed.js';

let postgres: TestPostgres;
let database: TestDatabase;

beforeAll(async () => {
  postgres = await startPostgres();
  database = await postgres.createDatabase();
  await migrate(database.ownerUrl);
}, 120_000);

afterAll(async () => {
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Runs `work` as `dawwen_owner`, which sees every tenant. */
async function asOwner<T>(work: (db: NodePgDatabase) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: database.ownerUrl });
  await client.connect();
  try {
    return await work(drizzle(client));
  } finally {
    await client.end();
  }
}

async function seedTenant(): Promise<string> {
  const rows = await asOwner((db) =>
    db.select({ id: tenants.id }).from(tenants).where(eq(tenants.synthetic, true)),
  );
  expect(rows).toHaveLength(1);
  return rows[0]?.id ?? '';
}

test('the seed adds one synthetic tenant, its owner, three workspaces and a project with items, every row in that tenant', async () => {
  await seed(database.ownerUrl);
  const tenantId = await seedTenant();

  const counts = await asOwner(async (db) => {
    const count = async (
      table:
        | typeof users
        | typeof user_settings
        | typeof workspaces
        | typeof projects
        | typeof tags
        | typeof items
        | typeof item_tags,
    ) => {
      const all = await db.select({ tenant: table.tenant_id }).from(table);
      expect(new Set(all.map((row) => row.tenant))).toEqual(new Set([tenantId]));
      return all.length;
    };
    return {
      users: await count(users),
      settings: await count(user_settings),
      workspaces: await count(workspaces),
      projects: await count(projects),
      tags: await count(tags),
      items: await count(items),
      itemTags: await count(item_tags),
    };
  });
  expect(counts).toEqual({
    users: 1,
    settings: 1,
    workspaces: 3,
    projects: 1,
    tags: 1,
    items: 3,
    itemTags: 1,
  });
  // Indexed for search like the Repo does it, tag names included.
  const indexed = await asOwner((db) =>
    db
      .select({ id: items.id })
      .from(items)
      .where(sql`${items.search_norm} @@ 'موردين'::tsquery`),
  );
  expect(indexed).toHaveLength(1);
});

test('the API role sees the Arabic sample workspaces through row-level security, in their order', async () => {
  const tenantId = await seedTenant();
  const db = createDatabase(database.appUrl, { max: 1, onError: () => undefined });
  try {
    const listed = await db.withTenant({ tenantId }, (tx) =>
      tx
        .select({ name: workspaces.name, kind: workspaces.kind })
        .from(workspaces)
        .orderBy(workspaces.sort_key),
    );
    expect(listed).toEqual([
      { name: 'مطعم زايد', kind: 'business' },
      { name: 'Toctive', kind: 'business' },
      { name: 'شخصي', kind: 'personal' },
    ]);
    const owner = await db.withTenant({ tenantId }, (tx) =>
      tx.select({ locale: users.locale, timezone: users.timezone }).from(users),
    );
    expect(owner).toEqual([{ locale: 'ar', timezone: 'Africa/Cairo' }]);

    // Another tenant sees none of it.
    const other = await db.withTenant({ tenantId: '01900000-0000-7000-9000-0000000000ff' }, (tx) =>
      tx.select({ count: sql<number>`count(*)::int` }).from(workspaces),
    );
    expect(other).toEqual([{ count: 0 }]);
  } finally {
    await db.close();
  }
});

test('seeding again adds nothing and keeps the changes made since', async () => {
  const tenantId = await seedTenant();
  await asOwner((db) =>
    db.update(workspaces).set({ name: 'المطعم' }).where(eq(workspaces.name, 'مطعم زايد')),
  );
  const before = await asOwner((db) => db.select().from(workspaces).orderBy(workspaces.sort_key));

  await seed(database.ownerUrl);
  await seed(database.ownerUrl);

  expect(await seedTenant()).toBe(tenantId);
  const after = await asOwner((db) => db.select().from(workspaces).orderBy(workspaces.sort_key));
  expect(after).toEqual(before);
  expect(after.map((row) => row.name)).toEqual(['المطعم', 'Toctive', 'شخصي']);
  const owners = await asOwner((db) => db.select({ id: users.id }).from(users));
  expect(owners).toHaveLength(1);
  const sample = await asOwner((db) => db.select({ id: items.id }).from(items));
  expect(sample).toHaveLength(3);
});
