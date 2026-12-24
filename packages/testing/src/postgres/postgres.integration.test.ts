// SPDX-License-Identifier: AGPL-3.0-only
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { CONTAINER_STOP_MS } from '../containers.js';
import { startPostgres, type TestPostgres } from './index.js';

let postgres: TestPostgres;
beforeAll(async () => {
  postgres = await startPostgres();
}, 120_000);
afterAll(() => postgres.stop(), CONTAINER_STOP_MS);

async function query(connectionString: string, sql: string): Promise<unknown[]> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return (await client.query<Record<string, unknown>>(sql)).rows;
  } finally {
    await client.end();
  }
}

test('databases have vector and trigram search, with Arabic text', async () => {
  const { appUrl } = await postgres.createDatabase();
  expect(await query(appUrl, "SELECT '[1,0]'::vector <=> '[0,1]'::vector AS distance")).toEqual([
    { distance: 1 },
  ]);
  expect(await query(appUrl, "SELECT similarity('المورد', 'المورد') AS score")).toEqual([
    { score: 1 },
  ]);
});

test('databases are isolated from each other', async () => {
  const [first, second] = [await postgres.createDatabase(), await postgres.createDatabase()];
  await query(first.ownerUrl, 'CREATE TABLE notes (id int)');
  expect(await query(second.ownerUrl, "SELECT to_regclass('notes') AS notes")).toEqual([
    { notes: null },
  ]);
});
