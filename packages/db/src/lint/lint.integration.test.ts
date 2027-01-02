// SPDX-License-Identifier: AGPL-3.0-only
import { CONTAINER_STOP_MS } from '@dawwen/testing';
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
}, CONTAINER_STOP_MS);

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
  ['a removed table', 'DROP TABLE idempotency_keys', ['in TABLE_ACCESS but not in the database']],
  [
    'row-level security off',
    'ALTER TABLE workspaces DISABLE ROW LEVEL SECURITY',
    ['security is off'],
  ],
  ['no policy', 'DROP POLICY tenant ON workspaces', ['public.workspaces: no policy "tenant"']],
  [
    'an open policy',
    'CREATE POLICY extra ON workspaces FOR SELECT USING (true)',
    ['policy "extra" is not one of'],
  ],
  [
    'an open check for writing',
    'ALTER POLICY tenant ON workspaces WITH CHECK (true)',
    ['policy "tenant" is not one of'],
  ],
  [
    'a condition that is always true',
    `ALTER POLICY tenant ON workspaces
      USING (true OR tenant_id = current_setting('app.tenant_id')::uuid)`,
    ['policy "tenant" is not one of'],
  ],
  [
    'a lookup on a table that sign-in does not search',
    `CREATE POLICY lookup ON workspaces FOR SELECT TO dawwen_auth
      USING (name = current_setting('app.lookup_key', true))`,
    ['policy "lookup" is not one of'],
  ],
  [
    'a lookup for another role',
    'ALTER POLICY lookup ON users TO dawwen_app',
    ['public.users: policy "lookup" is not one of'],
  ],
  [
    'shared rows in a table of tenants',
    `CREATE POLICY system ON workspaces FOR SELECT TO dawwen_app
      USING (tenant_id = '00000000-0000-0000-0000-000000000000'::uuid)`,
    ['public.workspaces: policy "system" is not one of'],
  ],
  [
    'more than the shared rows',
    'ALTER POLICY system ON ai_model_catalog USING (true)',
    ['public.ai_model_catalog: policy "system" is not one of'],
  ],
  [
    'reference data that the application may write in the system scope',
    'DROP POLICY system_write ON calendar_overrides',
    ['public.calendar_overrides: reference data without the policy "system_write"'],
  ],
  [
    'a guard that lets system rows through',
    'ALTER POLICY system_write ON calendar_overrides WITH CHECK (true)',
    ['public.calendar_overrides: policy "system_write" is not one of'],
  ],
  [
    'reference data that the application may delete',
    'GRANT DELETE ON calendar_overrides TO dawwen_app',
    [
      'public.calendar_overrides: right that is not in TABLE_ACCESS: dawwen_app: DELETE',
      'public.calendar_overrides: reference data that the application may delete',
    ],
  ],
  [
    'a guard on a table of tenants',
    `CREATE POLICY system_write ON workspaces AS RESTRICTIVE FOR ALL TO dawwen_app USING (true)
      WITH CHECK (NOT (tenant_id = '00000000-0000-0000-0000-000000000000'::uuid))`,
    ['public.workspaces: policy "system_write" is not one of'],
  ],
  [
    'all rows for the jobs',
    'CREATE POLICY jobs ON users FOR SELECT TO dawwen_ops USING (true)',
    ['public.users: policy "jobs" is not one of'],
  ],
  ['a sequence', 'CREATE SEQUENCE counter', ['public.counter: not in TABLE_ACCESS']],
  [
    'a right that can be passed on',
    'GRANT SELECT ON users TO dawwen_app WITH GRANT OPTION',
    ['dawwen_app: SELECT WITH GRANT OPTION', 'missing right'],
  ],
  [
    'a role that can create tables',
    'GRANT CREATE ON SCHEMA public TO dawwen_app',
    ['dawwen_app: can create objects in the schema public'],
  ],
  [
    'rights for future tables',
    'ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO dawwen_app',
    ['default privileges of dawwen_owner'],
  ],
  [
    'a public copy in an exempt schema',
    'CREATE TABLE pgboss.copy AS TABLE users; GRANT SELECT ON pgboss.copy TO PUBLIC',
    // PUBLIC includes the role of dashboards.
    ['pgboss.copy: right for PUBLIC: SELECT', 'pgboss.copy: dawwen_reporting has rights on it'],
  ],
  [
    'a function with the rights of its owner in another schema',
    'CREATE FUNCTION pgboss.peek() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$',
    ['pgboss.peek(): SECURITY DEFINER is not allowed'],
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
    [
      'right that is not in TABLE_ACCESS: PUBLIC: SELECT',
      'TABLE_ACCESS: dawwen_app: DELETE',
      'users: dawwen_reporting has rights on it',
    ],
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
    'a table for devices that PowerSync cannot read',
    'DROP POLICY replication ON workspaces',
    ['public.workspaces: for devices, but PowerSync cannot read its rows'],
  ],
  [
    'a table for devices that is not published',
    'ALTER PUBLICATION powersync DROP TABLE workspaces',
    ['public.workspaces: for devices but not in the publication'],
  ],
  [
    'a publication without deletions',
    `ALTER PUBLICATION powersync SET (publish = 'insert, update')`,
    ['powersync does not send every change'],
  ],
  [
    'a publication without a column',
    `ALTER PUBLICATION powersync DROP TABLE workspaces;
      ALTER PUBLICATION powersync ADD TABLE workspaces (id)`,
    ['powersync does not send every change'],
  ],
  [
    'a published table that is not for devices',
    'ALTER PUBLICATION powersync ADD TABLE users',
    ['public.users: in the publication but not for devices'],
  ],
  [
    'PowerSync on a table that is not for devices',
    `CREATE POLICY replication ON users FOR SELECT TO powersync_repl USING (true);
      GRANT SELECT ON users TO powersync_repl`,
    ['policy "replication" is not one of', 'not in TABLE_ACCESS: powersync_repl: SELECT'],
  ],
  [
    'all tenants for another role',
    'ALTER POLICY replication ON workspaces TO dawwen_app',
    ['public.workspaces: policy "replication" is not one of'],
  ],
  [
    'PowerSync with a right to write',
    'GRANT UPDATE ON workspaces TO powersync_repl',
    ['powersync_repl: UPDATE'],
  ],
  [
    'a function with the rights of its owner',
    'CREATE FUNCTION peek() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$',
    ['peek(): SECURITY DEFINER is not allowed'],
  ],
  [
    'a routing lookup that the application may call',
    'GRANT EXECUTE ON FUNCTION resolve_refresh(bytea) TO dawwen_app',
    ['resolve_refresh(bytea): wrong callers or settings for a routing lookup'],
  ],
  [
    'a routing lookup that everybody may call',
    'GRANT EXECUTE ON FUNCTION resolve_refresh(bytea) TO PUBLIC',
    ['resolve_refresh(bytea): wrong callers or settings for a routing lookup'],
  ],
  [
    'a routing lookup without its search path',
    'ALTER FUNCTION resolve_refresh(bytea) RESET search_path',
    ['resolve_refresh(bytea): wrong callers or settings for a routing lookup'],
  ],
  [
    'a credential lookup that the application may call before it needs it',
    'GRANT EXECUTE ON FUNCTION resolve_capture_credential(bytea) TO dawwen_app',
    ['resolve_capture_credential(bytea): wrong callers or settings for a routing lookup'],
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

test.each([
  [
    'a right on a table',
    'GRANT SELECT ON users TO dawwen_reporting',
    [
      'public.users: right that is not in TABLE_ACCESS: dawwen_reporting: SELECT',
      'users: dawwen_reporting has rights on it',
    ],
  ],
  [
    'a right on a table of another schema',
    'GRANT USAGE ON SCHEMA pgboss TO dawwen_reporting; GRANT SELECT ON pgboss.job TO dawwen_reporting',
    ['pgboss.job: dawwen_reporting has rights on it'],
  ],
  [
    'a view that is not a security barrier',
    `SET LOCAL ROLE dawwen_reporting_owner;
      ALTER VIEW reporting.queue_stats RESET (security_barrier); RESET ROLE`,
    ['reporting.queue_stats: is not a security_barrier view'],
  ],
  [
    'a right to write',
    `SET LOCAL ROLE dawwen_reporting_owner;
      GRANT UPDATE ON reporting.queue_stats TO dawwen_reporting; RESET ROLE`,
    ['reporting.queue_stats: right that reporting.ts does not give: dawwen_reporting: UPDATE'],
  ],
  [
    'a view that is not in REPORTING_VIEWS',
    'CREATE VIEW reporting.names AS SELECT name FROM tenants',
    ['reporting.names: not in REPORTING_VIEWS'],
  ],
  [
    'a view of another owner',
    `DROP VIEW reporting.queue_stats;
      CREATE VIEW reporting.queue_stats WITH (security_barrier) AS SELECT 1 AS queued_count;
      GRANT SELECT ON reporting.queue_stats TO dawwen_reporting`,
    ['reporting.queue_stats: owned by dawwen_owner, not by dawwen_reporting_owner'],
  ],
  [
    'a missing view',
    'DROP VIEW reporting.ai_usage_daily',
    ['reporting.ai_usage_daily: in REPORTING_VIEWS but not in the database'],
  ],
  [
    'an owner of the views that can create more',
    'GRANT CREATE ON SCHEMA reporting TO dawwen_reporting_owner',
    ['dawwen_reporting_owner: can create objects in the schema reporting'],
  ],
])('finds %s for dashboards (06-quality §8.1)', async (_, change, expected) => {
  await client.query('BEGIN');
  try {
    await client.query(change);
    const problems = await findProblems(client);
    expect(problems).toHaveLength(expected.length);
    for (const part of expected) expect(problems).toContainEqual(expect.stringContaining(part));
  } finally {
    await client.query('ROLLBACK');
  }
});
