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
    // Closed until row-level security exists (T0.4-03).
    await expect(app.query('SELECT * FROM users')).rejects.toThrow(/permission denied/);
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
