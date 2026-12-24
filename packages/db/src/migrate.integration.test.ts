// SPDX-License-Identifier: AGPL-3.0-only
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { lintDatabase } from './lint/lint.js';
import { migrate } from './migrate.js';

let postgres: TestPostgres;
beforeAll(async () => {
  postgres = await startPostgres();
}, 120_000);
afterAll(() => postgres.stop(), CONTAINER_STOP_MS);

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
  const policies = async () =>
    (
      await owner.query<{ oid: number }>(
        `SELECT oid FROM pg_policy WHERE polname = 'replication' ORDER BY 1`,
      )
    ).rows;
  try {
    const before = await policies();
    await migrate(ownerUrl);
    expect(await policies()).toEqual(before);

    for (const damage of [
      'DROP POLICY replication ON workspaces; ALTER PUBLICATION powersync SET TABLE users',
      'CREATE POLICY replication ON users FOR SELECT TO powersync_repl USING (true)',
      'ALTER POLICY replication ON workspaces USING (false)',
      'ALTER POLICY replication ON workspaces TO dawwen_app',
      `ALTER PUBLICATION powersync SET (publish = 'insert')`,
      'ALTER PUBLICATION powersync SET TABLE workspaces (id)',
      'DROP PUBLICATION powersync',
    ]) {
      await owner.query(damage);
      expect(await lintDatabase(ownerUrl), damage).not.toEqual([]);
      await migrate(ownerUrl);
      expect(await lintDatabase(ownerUrl), damage).toEqual([]);
    }
  } finally {
    await owner.end();
  }
}, 60_000);
