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

test('a template is prepared once, and each copy starts from it on its own', async () => {
  let prepared = 0;
  const template = await postgres.createTemplate(async ({ ownerUrl }) => {
    prepared += 1;
    await query(ownerUrl, 'CREATE TABLE notes (id int); INSERT INTO notes VALUES (1)');
    // A connection the preparation leaves open does not stop the copies.
    const client = new pg.Client({ connectionString: ownerUrl });
    await client.connect();
    client.on('error', () => undefined);
  });
  const [first, second] = [await template.createDatabase(), await template.createDatabase()];
  await query(first.ownerUrl, 'INSERT INTO notes VALUES (2)');
  expect(await query(first.ownerUrl, 'SELECT count(*)::int AS notes FROM notes')).toEqual([
    { notes: 2 },
  ]);
  expect(await query(second.ownerUrl, 'SELECT count(*)::int AS notes FROM notes')).toEqual([
    { notes: 1 },
  ]);
  expect(prepared).toBe(1);
});
