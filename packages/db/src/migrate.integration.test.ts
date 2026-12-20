// SPDX-License-Identifier: AGPL-3.0-only
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { migrate } from './migrate.js';

let postgres: TestPostgres;
beforeAll(async () => {
  postgres = await startPostgres();
}, 120_000);
afterAll(() => postgres.stop());

test('migrates twice, and the application role cannot change the schema', async () => {
  const database = await postgres.createDatabase();
  // At the same time, as when two deployments overlap.
  await Promise.all([migrate(database.ownerUrl), migrate(database.ownerUrl)]);

  const app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  try {
    await expect(app.query('SELECT * FROM pgboss.queue')).resolves.toMatchObject({ rows: [] });
    await expect(app.query('CREATE TABLE pgboss.x (id int)')).rejects.toThrow(/permission denied/);
    await expect(app.query('CREATE TABLE public.x (id int)')).rejects.toThrow(/permission denied/);
    await expect(app.query('DROP TABLE pgboss.version')).rejects.toThrow(/must be owner/);
  } finally {
    await app.end();
  }
}, 30_000);

test('fails for a role without rights, instead of reporting success', async () => {
  const database = await postgres.createDatabase();
  await expect(migrate(database.appUrl)).rejects.toMatchObject({
    cause: { message: expect.stringContaining('permission denied') as string },
  });
});

test('a migration repairs what PowerSync may read, and leaves the rest alone', async () => {
  const { ownerUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  const state = async () =>
    (
      await owner.query<{ published: string[]; readable: string[] }>(`
        SELECT (SELECT array_agg(tablename ORDER BY tablename) FROM pg_publication_tables
                 WHERE pubname = 'powersync') AS published,
               (SELECT array_agg(polrelid::regclass || ' ' || oid ORDER BY oid) FROM pg_policy
                 WHERE polname = 'replication') AS readable`)
    ).rows[0];
  try {
    const before = await state();
    await migrate(ownerUrl);
    expect(await state()).toEqual(before);

    await owner.query(`
      DROP POLICY replication ON workspaces;
      CREATE POLICY replication ON users FOR SELECT TO powersync_repl USING (true);
      ALTER PUBLICATION powersync SET TABLE users`);
    await migrate(ownerUrl);
    const after = await state();
    expect(after?.published).toEqual(before?.published);
    const names = (policies?: string[]) => policies?.map((one) => one.split(' ')[0]).sort();
    expect(names(after?.readable)).toEqual(names(before?.readable));
  } finally {
    await owner.end();
  }
}, 30_000);
