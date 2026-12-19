// SPDX-License-Identifier: AGPL-3.0-only
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { migrate } from '../migrate.js';
import { findProblems, lintDatabase } from './lint.js';

let postgres: TestPostgres;
let ownerUrl: string;
let client: pg.Client;
beforeAll(async () => {
  postgres = await startPostgres();
  ({ ownerUrl } = await postgres.createDatabase());
  await migrate(ownerUrl);
  client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
}, 120_000);
afterAll(async () => {
  await client.end();
  await postgres.stop();
});

test('the migrated schema passes', async () => {
  expect(await lintDatabase(ownerUrl)).toEqual([]);
});

test.each([
  [
    'a new table',
    'CREATE TABLE notes (id int)',
    ['public.notes: not in TABLE_ACCESS and not exempt'],
  ],
  [
    'a new schema',
    'CREATE SCHEMA x; CREATE TABLE x.notes (id int)',
    ['x.notes: not in TABLE_ACCESS'],
  ],
  [
    'a new view',
    'CREATE VIEW names AS SELECT name FROM tenants',
    ['public.names: not in TABLE_ACCESS'],
  ],
  ['a removed table', 'DROP TABLE tenant_secrets', ['in TABLE_ACCESS but not in the database']],
  [
    'row-level security off',
    'ALTER TABLE workspaces DISABLE ROW LEVEL SECURITY',
    ['security is off'],
  ],
  ['no policy', 'DROP POLICY tenant ON workspaces', ['public.workspaces: no policy "tenant"']],
  [
    'an open policy',
    'CREATE POLICY extra ON workspaces FOR SELECT USING (true)',
    ['policy does not check app.tenant_id: extra: true'],
  ],
  [
    'an open check for writing',
    'ALTER POLICY tenant ON workspaces WITH CHECK (true)',
    ['policy does not check app.tenant_id: tenant: true'],
  ],
  [
    'an optional tenant',
    'ALTER TABLE workspaces ALTER tenant_id DROP NOT NULL',
    ['public.workspaces: no tenant_id that is NOT NULL'],
  ],
  [
    'a foreign key without the tenant',
    'ALTER TABLE workspaces ADD owner uuid CONSTRAINT loose REFERENCES users (id)',
    ['foreign key loose does not include the tenant'],
  ],
  [
    'an extra right',
    'GRANT DELETE ON workspaces TO dawwen_app; GRANT SELECT ON users TO PUBLIC',
    ['right that is not in TABLE_ACCESS: PUBLIC: SELECT', 'TABLE_ACCESS: dawwen_app: DELETE'],
  ],
  [
    'a missing right',
    'REVOKE SELECT ON users FROM dawwen_app',
    ['missing right: dawwen_app: SELECT'],
  ],
  [
    'a right on a column',
    'GRANT UPDATE (name) ON tenants TO dawwen_ops',
    ['rights on single columns'],
  ],
  [
    'a function with the rights of its owner',
    'CREATE FUNCTION peek() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$',
    ['peek(): SECURITY DEFINER is not allowed'],
  ],
])('[F0.4-AC4] finds %s', async (_, change, expected) => {
  await client.query('BEGIN');
  try {
    await client.query(change);
    const problems = await findProblems(client);
    expect(problems).toHaveLength(expected.length);
    expected.forEach((part, n) => {
      expect(problems[n]).toContain(part);
    });
  } finally {
    await client.query('ROLLBACK');
  }
});
