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
import { compareSynced, findContracts, readSynced, splitSql } from './check-migrations.js';

const root = resolve(import.meta.dirname, '../..');
const MIGRATIONS = 'packages/db/migrations';
const SYNCED = 'packages/sync/src/client/synced-tables.gen.ts';

test('splits statements, not texts and functions', () => {
  const sql = `
    -- DROP TABLE a;
    CREATE FUNCTION f() RETURNS trigger AS $$ BEGIN DELETE FROM x; END $$;--> statement-breakpoint
    INSERT INTO "a;b" VALUES ('DROP TABLE; it''s'); /* ; */ UPDATE t
      SET a = 1`;
  expect(splitSql(sql)).toEqual([
    "CREATE FUNCTION f() RETURNS trigger AS ''",
    `INSERT INTO "a;b" VALUES ('')`,
    'UPDATE t SET a = 1',
  ]);
});

describe('[F0.7-AC3] migrations', () => {
  test.each([
    'CREATE TABLE "notes" ("id" uuid NOT NULL); ALTER TABLE "public"."notes" ENABLE ROW LEVEL SECURITY; CREATE UNIQUE INDEX "i" ON "notes" USING btree ("id"); CREATE TRIGGER t BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION f()',
    'ALTER TABLE "notes" ADD COLUMN "title" text',
    `ALTER TABLE "notes" ADD COLUMN "title" text DEFAULT 'a, b' NOT NULL`,
    'ALTER TABLE notes ADD COLUMN a numeric(5, 2), ADD COLUMN b int',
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
  ])('takes something away, or could: %s', (sql) => {
    expect(findContracts(`CREATE TABLE other (id int); ${sql}`)).toHaveLength(1);
  });

  test('judges the migrations that exist as a person would', () => {
    const found = readdirSync(resolve(root, MIGRATIONS))
      .filter((name) => name.endsWith('.sql'))
      .filter((name) => findContracts(readFileSync(resolve(root, MIGRATIONS, name), 'utf8'))[0]);
    // Triggers, security and a new type for columns of tables that the migration before had made.
    expect(found).toEqual([
      '0001_updated-at-and-system-tenant.sql',
      '0002_row-level-security.sql',
      '0004_owner-is-immutable.sql',
      '0005_workspace-colors-and-icons.sql',
    ]);
  });
});

test('[F0.7-AC3] finds what installed apps would miss', () => {
  const source = readFileSync(resolve(root, SYNCED), 'utf8');
  const before = readSynced(source);
  expect(before.get('workspaces')?.get('name')).toBe('text');
  expect(compareSynced(before, before)).toEqual([]);
  expect(compareSynced(new Map(), before)).toEqual([]);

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
    for (const folder of [MIGRATIONS, 'packages/sync/src/client', 'tools/scripts']) {
      mkdirSync(join(copy, folder), { recursive: true });
    }
    cpSync(resolve(root, MIGRATIONS), join(copy, MIGRATIONS), { recursive: true });
    for (const file of [SYNCED, 'tools/scripts/check-migrations.ts']) {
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

  test('a migration that is on main never changes, also not with the label', () => {
    add('CREATE TABLE x (id int);');
    writeFileSync(join(copy, MIGRATIONS, '0000_identity.sql'), 'SELECT 1;');
    const result = run('true');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('0000_identity.sql: is already on main');
  });
});
