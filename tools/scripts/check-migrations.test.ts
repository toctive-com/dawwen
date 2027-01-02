// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  compareFilters,
  compareSynced,
  findContracts,
  readFilters,
  readSynced,
  splitSql,
} from './check-migrations.js';

const root = resolve(import.meta.dirname, '../..');
const MIGRATIONS = 'packages/db/migrations';
const STREAMS = 'infra/powersync/sync.yaml';
const SYNCED = 'packages/sync/src/client/synced-tables.gen.ts';

test('splits statements, not texts and functions', () => {
  const sql = `
    -- DROP TABLE a;
    CREATE FUNCTION f() RETURNS trigger AS $$ BEGIN DELETE FROM x; END $$;--> statement-breakpoint
    INSERT INTO "a;b" VALUES ('DROP TABLE; it''s'); /* ; */ UPDATE t
      SET a = 1`;
  expect(splitSql(sql)).toEqual([
    "CREATE FUNCTION f() RETURNS trigger AS ''",
    `INSERT INTO "a_b" VALUES ('')`,
    'UPDATE t SET a = 1',
  ]);
});

describe('[F0.7-AC3] migrations', () => {
  test.each([
    'CREATE TABLE "notes" ("id" uuid NOT NULL); ALTER TABLE "public"."notes" ENABLE ROW LEVEL SECURITY; CREATE UNIQUE INDEX ON "notes" ("id"); CREATE TRIGGER t BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION f()',
    'ALTER TABLE "notes" ADD COLUMN "title" text',
    `ALTER TABLE "notes" ADD COLUMN "title" text DEFAULT 'a, b' NOT NULL`,
    'ALTER TABLE notes ADD COLUMN a numeric(5, 2), ADD COLUMN b int NOT NULL DEFAULT(1)',
    'ALTER TABLE "notes" ALTER COLUMN "title" DROP NOT NULL',
    'ALTER TABLE "notes" DROP CONSTRAINT "notes_share_check"',
    `ALTER TYPE "public"."theme" ADD VALUE 'sepia'`,
    'CREATE INDEX "i" ON "notes" USING btree ("title")',
    `UPDATE notes SET title = 'x' WHERE title IS NULL`,
  ])('only adds: %s', (sql) => {
    expect(findContracts(sql)).toEqual([]);
  });

  test.each([
    'DROP TABLE "notes"',
    'ALTER TABLE "notes" DROP COLUMN "title"',
    'ALTER TABLE notes ADD COLUMN a int, DROP COLUMN b',
    'ALTER TABLE "notes" RENAME COLUMN "title" TO "name"',
    'ALTER TABLE "notes" ADD COLUMN "title" text NOT NULL',
    'ALTER TABLE "notes" ALTER COLUMN "title" SET NOT NULL',
    'ALTER TABLE "notes" ALTER COLUMN "title" DROP DEFAULT',
    'ALTER TABLE "notes" ALTER COLUMN "title" SET DATA TYPE integer',
    'ALTER TABLE "notes" ADD CONSTRAINT "c" CHECK (title > 0)',
    'ALTER TABLE "notes" ADD UNIQUE (title)',
    'ALTER TABLE "notes" DROP CONSTRAINT "notes_title_key"',
    'CREATE UNIQUE INDEX "i" ON "notes" USING btree ("title")',
    'CREATE TRIGGER t BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION f()',
    'DROP POLICY "tenant" ON "notes"',
    'DROP TYPE "theme"',
    'DELETE FROM notes',
    'DO $$ BEGIN END $$',
    'CREATE POLICY "p" ON "notes" AS RESTRICTIVE FOR SELECT USING (false)',
    "INSERT INTO t VALUES (E'\\''); DROP TABLE notes; INSERT INTO t VALUES ('x')",
    'UPDATE t SET a$$ = 1; DROP TABLE notes; UPDATE t SET b$$ = 1',
    'CREATE TABLE IF NOT EXISTS notes (id int); ALTER TABLE notes DROP COLUMN title',
    'CREATE TABLE audit.notes (id int); ALTER TABLE notes DROP COLUMN title',
    'ALTER TABLE audit.other DROP COLUMN title',
    'ALTER TABLE notes ADD COLUMN "(" int, DROP COLUMN y, ADD COLUMN ")" int',
    'ALTER TABLE notes ADD COLUMN "a default b" int NOT NULL',
  ])('takes something away, or could: %s', (sql) => {
    expect(findContracts(`CREATE TABLE other (id int); ${sql}`)).toHaveLength(1);
  });

  test('a function may lose rights in the migration that creates it, and anything may gain rights', () => {
    const create = 'CREATE FUNCTION peek(x bytea) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;';
    expect(
      findContracts(
        `${create} REVOKE ALL ON FUNCTION peek(bytea) FROM PUBLIC; GRANT EXECUTE ON FUNCTION peek(bytea) TO dawwen_auth;`,
      ),
    ).toEqual([]);
    expect(findContracts('REVOKE ALL ON FUNCTION old_one(bytea) FROM PUBLIC')).toHaveLength(1);
    expect(findContracts('REVOKE SELECT ON notes FROM dawwen_app')).toHaveLength(1);
  });

  test('judges the migrations that exist as a person would', () => {
    const found = readdirSync(resolve(root, MIGRATIONS))
      .filter((name) => name.endsWith('.sql'))
      .filter((name) => findContracts(readFileSync(resolve(root, MIGRATIONS, name), 'utf8'))[0]);
    // Triggers, security and a new type for columns of tables that the migration before had made; 0017 adds the
    // checks of F4.1 to workspaces before any release used them, 0019 the trigger that keeps the Personal one
    // personal, and 0020 the folded name key. 0029 adds the foreign keys of `items.source_capture_id` and
    // `capture_requests.capture_id` to the new `captures`: no row could name a capture before it existed. 0030 makes
    // the postponements of 0022 insert-only in the database (a trigger, T5.3-01): no released app updates them. 0031
    // adds the restrictive `system_write` policy to `ai_model_catalog`, which the application only reads, so it
    // refuses nothing that worked before. 0034 adds the recurrence columns of `items` with their key, foreign key and
    // CHECKs (T4.3-04): every existing row has none of the new columns, so each CHECK holds, and no released app
    // writes them. 0040 adds the key `(tenant_id, id)` to `tenant_secrets` for `calendar_accounts.secret_id`: `id` is
    // the primary key, so every existing row already holds it. 0041 adds `focus_sessions.paused_at` with its CHECK
    // (T5.7-02): no command paused a session before, so every row is unpaused and holds it.
    expect(found).toEqual([
      '0001_updated-at-and-system-tenant.sql',
      '0002_row-level-security.sql',
      '0004_owner-is-immutable.sql',
      '0005_workspace-colors-and-icons.sql',
      '0010_synthetic-tenant.sql',
      '0012_probe-credential.sql',
      '0013_step-up.sql',
      '0017_workspace-checks.sql',
      '0019_personal-kind.sql',
      '0020_workspace-name-norm.sql',
      '0029_captures.sql',
      '0030_item-postponements-tombstone.sql',
      '0031_calendar-overrides.sql',
      '0034_recurrence-series.sql',
      '0040_calendar-sync.sql',
      '0041_time-entries.sql',
    ]);
  });
});

test('[F0.7-AC3] finds what installed apps would miss', () => {
  const source = readFileSync(resolve(root, SYNCED), 'utf8');
  const before = readSynced(source);
  expect(before.get('workspaces')?.get('name')).toBe('text');
  // The decoding of the same column, further down in the file, is not its type.
  expect(before.get('workspaces')?.get('work_days')).toBe('text');
  expect(compareSynced(before, before)).toEqual([]);
  expect(compareSynced(new Map(), before)).toEqual([]);
  expect(() => readSynced('export const SYNCED_TABLES = {}')).toThrow('another form');

  const after = readSynced(
    source
      .replace(/ {2}user_settings: \{[^}]*\},\n/, '')
      .replace(/(workspaces: \{[^}]*?) {4}color: 'text',\n/, '$1')
      .replace(/(workspaces: \{[^}]*?sort_key: )'text'/, "$1'integer'"),
  );
  expect(compareSynced(before, after)).toEqual([
    'user_settings: devices do not receive this table any more',
    'workspaces.color: devices do not receive it any more',
    'workspaces.sort_key: was text, is integer',
  ]);
});

test('[F0.7-AC3] finds a filter that changed', () => {
  const source = readFileSync(resolve(root, STREAMS), 'utf8');
  const before = readFilters(source);
  expect([...before.keys()].sort()).toEqual(
    [...readSynced(readFileSync(resolve(root, SYNCED), 'utf8')).keys()].sort(),
  );
  expect(compareFilters(before, before)).toEqual([]);
  const after = readFilters(
    source.replace(/(FROM "workspaces"\s+WHERE .*)/, `$1 AND "kind" = 'x'`),
  );
  expect(compareFilters(before, after)).toEqual([
    `workspaces: devices receive other rows: "tenant_id" = auth.parameter('tenant_id') AND "kind" = 'x'`,
  ]);
  // Reference data has a second query, for the rows of the system tenant, which is compared too.
  const shared = readFilters(
    source.replace(
      /(FROM "calendar_overrides"\s+WHERE "tenant_id" = '0[^']*')/,
      `$1 AND "kind" = 'x'`,
    ),
  );
  expect(compareFilters(before, shared)).toEqual([
    expect.stringMatching(/^calendar_overrides: devices receive other rows: .* \| .*"kind" = 'x'/),
  ]);
  expect(() => readFilters('streams: {}')).toThrow('another form');
});

describe('in a repository', () => {
  let copy: string;
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: copy,
    });
  const run = (CONTRACT = '') =>
    spawnSync('node', [resolve(copy, 'tools/scripts/check-migrations.ts'), 'HEAD'], {
      encoding: 'utf8',
      env: { ...process.env, CONTRACT },
    });
  const add = (sql: string) => {
    writeFileSync(join(copy, MIGRATIONS, '9999_test.sql'), sql);
    git('add', '-A');
  };

  beforeAll(() => {
    copy = mkdtempSync(join(tmpdir(), 'dawwen-migrations-'));
    for (const folder of [
      MIGRATIONS,
      'packages/sync/src/client',
      'tools/scripts',
      'infra/powersync',
    ]) {
      mkdirSync(join(copy, folder), { recursive: true });
    }
    cpSync(resolve(root, MIGRATIONS), join(copy, MIGRATIONS), { recursive: true });
    for (const file of [SYNCED, STREAMS, 'tools/scripts/check-migrations.ts']) {
      cpSync(resolve(root, file), join(copy, file));
    }
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'base', '--no-gpg-sign');
  });
  afterAll(() => {
    rmSync(copy, { recursive: true });
  });

  test('[F0.7-AC3] a dropped column fails without the label, and passes with it', () => {
    add('ALTER TABLE "workspaces" ADD COLUMN "x" text;');
    expect(run()).toMatchObject({ status: 0, stderr: '' });
    add('ALTER TABLE "workspaces" DROP COLUMN "color";');
    expect(run().status).toBe(1);
    expect(run().stderr).toContain('migration: ALTER TABLE "workspaces" DROP COLUMN "color"');
    expect(run('true')).toMatchObject({ status: 0 });
  });

  test('a comment at the end of one migration does not hide the next one', () => {
    add('DROP TABLE "workspaces";');
    writeFileSync(
      join(copy, MIGRATIONS, '9998_test.sql'),
      'UPDATE workspaces SET color = NULL -- x',
    );
    git('add', '-A');
    expect(run()).toMatchObject({
      status: 1,
      stderr: expect.stringContaining('DROP TABLE') as string,
    });
    rmSync(join(copy, MIGRATIONS, '9998_test.sql'));
  });

  test('a migration that is on main never changes, also not with the label', () => {
    add('CREATE TABLE x (id int);');
    writeFileSync(join(copy, MIGRATIONS, '0000_identity.sql'), 'SELECT 1;');
    const result = run('true');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('0000_identity.sql: is already on main');

    rmSync(join(copy, MIGRATIONS, '0000_identity.sql'));
    expect(run('true').stderr).toContain('0000_identity.sql: is already on main');
  });
});
