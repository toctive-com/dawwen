// SPDX-License-Identifier: AGPL-3.0-only
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { detectScript, normalizeArabic } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate as migrateTables } from 'drizzle-orm/node-postgres/migrator';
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
  // Two full runs back to back (the second waits on the first's lock), on a CI runner shared by
  // the other integration suites. It went past 30 s again and again as the migration list grew.
}, 120_000);

test('fails for a role without rights, instead of reporting success', async () => {
  const database = await postgres.createDatabase();
  await expect(migrate(database.appUrl)).rejects.toMatchObject({
    cause: { message: expect.stringContaining('permission denied') as string },
  });
});

/** Lists the `replication` policies by oid, so a no-op migrate can be told from one that rebuilt them. */
async function replicationPolicies(owner: pg.Client): Promise<{ oid: number }[]> {
  return (
    await owner.query<{ oid: number }>(
      `SELECT oid FROM pg_policy WHERE polname = 'replication' ORDER BY 1`,
    )
  ).rows;
}

test('a second migrate leaves what PowerSync may read alone', async () => {
  const { ownerUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    const before = await replicationPolicies(owner);
    await migrate(ownerUrl);
    expect(await replicationPolicies(owner)).toEqual(before);
  } finally {
    await owner.end();
  }
}, 120_000);

// One fresh database per kind of damage: two migrate runs and two lints each. A single test that
// repaired them all in turn ran nine migrates and fourteen lints and passed its 120 s on a busy
// runner only some of the time.
test.each([
  'DROP POLICY replication ON workspaces; ALTER PUBLICATION powersync SET TABLE users',
  'CREATE POLICY replication ON users FOR SELECT TO powersync_repl USING (true)',
  'ALTER POLICY replication ON workspaces USING (false)',
  'ALTER POLICY replication ON workspaces TO dawwen_app',
  `ALTER PUBLICATION powersync SET (publish = 'insert')`,
  'ALTER PUBLICATION powersync SET TABLE workspaces (id)',
  'DROP PUBLICATION powersync',
])(
  'a migration repairs what PowerSync may read after: %s',
  async (damage) => {
    const { ownerUrl } = await postgres.createDatabase();
    await migrate(ownerUrl);
    const owner = new pg.Client({ connectionString: ownerUrl });
    await owner.connect();
    try {
      await owner.query(damage);
    } finally {
      await owner.end();
    }
    expect(await lintDatabase(ownerUrl)).not.toEqual([]);
    await migrate(ownerUrl);
    expect(await lintDatabase(ownerUrl)).toEqual([]);
  },
  120_000,
);

/** Runs the migrations before `tag` only, as a database that an older release left behind. */
async function migrateBefore(ownerUrl: string, tag: string): Promise<void> {
  const source = resolve(import.meta.dirname, '../migrations');
  const folder = mkdtempSync(join(tmpdir(), 'dawwen-migrations-'));
  try {
    cpSync(source, folder, { recursive: true });
    const journalFile = join(folder, 'meta/_journal.json');
    const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: { tag: string }[] };
    const end = journal.entries.findIndex((entry) => entry.tag === tag);
    expect(end, tag).toBeGreaterThan(0);
    journal.entries = journal.entries.slice(0, end);
    writeFileSync(journalFile, JSON.stringify(journal));
    const client = new pg.Client({ connectionString: ownerUrl });
    await client.connect();
    try {
      await migrateTables(drizzle(client), { migrationsFolder: folder });
    } finally {
      await client.end();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('0017 gives every tenant one Personal workspace and turns old vocabulary into terms', async () => {
  const { ownerUrl } = await postgres.createDatabase();
  await migrateBefore(ownerUrl, '0017_workspace-checks');
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  const [none, archived, twice, named] = [testId(1), testId(2), testId(3), testId(4)];
  const row = (id: number, tenant: string, name: string, kind: string, extra = '') =>
    `('${testId(id)}', '${tenant}', '${name}', '${kind}', 'a${id}', '{"kind":"system"}'${extra})`;
  try {
    await owner.query(
      `INSERT INTO tenants (id, name) VALUES ('${none}', 'n'), ('${archived}', 'a'), ('${twice}', 't'), ('${named}', 'm')`,
    );
    await owner.query(`INSERT INTO workspaces (id, tenant_id, name, kind, sort_key, created_by, vocabulary) VALUES
      ${row(10, none, 'مطعم', 'business', `, '["المورد", {"term": "شيفت", "variants": [], "kind": "jargon"}]'`)}`);
    await owner.query(`INSERT INTO workspaces (id, tenant_id, name, kind, sort_key, created_by, archived_at) VALUES
      ${row(11, archived, 'شخصي', 'personal', ', now()')}`);
    await owner.query(`INSERT INTO workspaces (id, tenant_id, name, kind, sort_key, created_by) VALUES
      ${row(12, twice, 'أنا', 'personal')}, ${row(13, twice, 'البيت', 'personal')}, ${row(14, named, 'شخصي', 'business')}`);

    await migrate(ownerUrl);

    const { rows } = await owner.query<{
      tenant_id: string;
      name: string;
      archived_at: Date | null;
    }>(
      `SELECT tenant_id, name, archived_at FROM workspaces WHERE kind = 'personal' ORDER BY tenant_id`,
    );
    expect(rows).toEqual([
      { tenant_id: none, name: 'شخصي', archived_at: null },
      { tenant_id: archived, name: 'شخصي', archived_at: null },
      // The first in the switcher keeps it; the other is a business now.
      { tenant_id: twice, name: 'أنا', archived_at: null },
      { tenant_id: named, name: 'Personal', archived_at: null },
    ]);
    const vocabulary = await owner.query<{ vocabulary: unknown }>(
      `SELECT vocabulary FROM workspaces WHERE id = '${testId(10)}'`,
    );
    expect(vocabulary.rows[0]?.vocabulary).toEqual([
      { term: 'المورد', variants: [], kind: 'jargon' },
      { term: 'شيفت', variants: [], kind: 'jargon' },
    ]);
  } finally {
    await owner.end();
  }
}, 60_000);

test('0020 copies the fold of core into name_norm, and gives a second live name of the same key its own', async () => {
  const { ownerUrl } = await postgres.createDatabase();
  await migrateBefore(ownerUrl, '0020_workspace-name-norm');
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  const tenant = testId(1);
  const names = ['شخصي', ' مؤسسة  إسلام ', 'فرع ١٢ـ', 'Zayed KITCHEN', 'المطعم', 'المطعّم'];
  try {
    await owner.query(`INSERT INTO tenants (id, name) VALUES ('${tenant}', 't')`);
    for (const [n, name] of names.entries()) {
      await owner.query(
        `INSERT INTO workspaces (id, tenant_id, name, kind, sort_key, created_by)
         VALUES ($1, $2, $3, $4, $5, '{"kind":"system"}')`,
        [testId(10 + n), tenant, name, n === 0 ? 'personal' : 'business', `a${n}`],
      );
    }

    await migrate(ownerUrl);

    const { rows } = await owner.query<{ id: string; name: string; name_norm: string }>(
      'SELECT id, name, name_norm FROM workspaces ORDER BY sort_key',
    );
    const second = testId(10 + names.length - 1);
    expect(rows.map(({ name_norm }) => name_norm)).toEqual([
      ...names.slice(0, -1).map(normalizeArabic),
      `${normalizeArabic('المطعم')} #${second}`,
    ]);
  } finally {
    await owner.end();
  }
}, 60_000);

test('0021 gives the workspaces from before the aliases that the server would write', async () => {
  const { ownerUrl } = await postgres.createDatabase();
  await migrateBefore(ownerUrl, '0021_entity-aliases');
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  const tenant = testId(1);
  const names: [string, string | null][] = [
    ['شخصي', 'Personal'],
    [' مؤسسة  إسلام ', 'el mo2ssa'],
    ['مطبخ زايد El', 'Zayed KITCHEN'],
    ['Kahwet 3am Sayed', 'قهوة عم سيد'],
    ['Studio 54', null],
    ['المطعّم', 'المطعم'],
    ['ورشة ١٢ـ', 'Café Zayed'],
    ['B2B Sales', 'ﻣﻄﻌﻢ'],
    ['Mo2 Store', "3'ada × 2"],
  ];
  try {
    await owner.query(`INSERT INTO tenants (id, name) VALUES ('${tenant}', 't')`);
    for (const [n, [name, name_alt]] of names.entries()) {
      await owner.query(
        `INSERT INTO workspaces (id, tenant_id, name, name_norm, name_alt, kind, sort_key, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, '{"kind":"system"}')`,
        [
          testId(10 + n),
          tenant,
          name,
          `k${n}`,
          name_alt,
          n === 0 ? 'personal' : 'business',
          `a${n}`,
        ],
      );
    }

    await migrate(ownerUrl);

    const { rows } = await owner.query<{
      entity_id: string;
      alias: string;
      alias_norm: string;
      script: string;
    }>(
      `SELECT entity_id, alias, alias_norm, script FROM entity_aliases
        WHERE workspace_id = entity_id AND entity_type = 'workspace' AND source = 'user' AND weight = 1
          AND provenance = 'owner' AND expires_at IS NULL
        ORDER BY entity_id, alias_norm COLLATE "C"`,
    );
    const expected = names.flatMap(([name, name_alt], n) => {
      const byNorm = new Map<string, string>();
      for (const alias of [name, name_alt]) {
        if (alias !== null && !byNorm.has(normalizeArabic(alias)))
          byNorm.set(normalizeArabic(alias), alias);
      }
      return [...byNorm]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([alias_norm, alias]) => ({
          entity_id: testId(10 + n),
          alias,
          alias_norm,
          script: detectScript(alias),
        }));
    });
    expect(rows).toEqual(expected);
  } finally {
    await owner.end();
  }
}, 60_000);
