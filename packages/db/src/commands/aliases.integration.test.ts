// SPDX-License-Identifier: AGPL-3.0-only
import {
  type AnyCommand,
  archiveWorkspace,
  createWorkspace,
  RENAMED_ALIAS_DAYS,
  updateWorkspace,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { entity_aliases, tenants, users, workspaces } from '../schema/index.js';
import { NEW_ROW, writeAliases } from './aliases.js';
import { withNameNorm } from './repo.js';
import { type CommandOrigin, runCommand } from './run.js';

const A = testId(1);
const session = { tenantId: A, userId: testId(11) };
const origin: CommandOrigin = { source: 'ui', actor: { kind: 'user', user_id: session.userId } };
const DAY_MS = 86_400_000;

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let count = 1000;
const newId = () => testId(count++);
let workspace = 100;

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [A]);
  const all = drizzle(owner);
  await all.insert(tenants).values({ id: A, name: 'x' });
  await all.insert(users).values({
    id: session.userId,
    tenant_id: A,
    email: 'a@example.com',
    display_name: 'x',
    role: 'owner',
    locale: 'ar',
    timezone: 'Africa/Cairo',
  });
  db = createDatabase(appUrl, { max: 2, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const run = (command: AnyCommand, args: unknown, now: Date) =>
  db.withTenant(session, (tx) => runCommand(tx, command, args, { session, origin, now, newId }));

const aliasesOf = (id: string) =>
  db.withTenant(session, (tx) =>
    tx
      .select({
        alias: entity_aliases.alias,
        alias_norm: entity_aliases.alias_norm,
        script: entity_aliases.script,
        source: entity_aliases.source,
        weight: entity_aliases.weight,
        workspace_id: entity_aliases.workspace_id,
        expires_at: entity_aliases.expires_at,
      })
      .from(entity_aliases)
      .where(eq(entity_aliases.entity_id, id))
      .orderBy(asc(entity_aliases.alias_norm)),
  );

const create = async (name: string, name_alt?: string) => {
  const id = testId(workspace++);
  await run(createWorkspace, { id, sort_key: `b${workspace}`, name, name_alt }, new Date());
  return id;
};

describe('[F4.1-AC2] the server writes the names of a workspace as its aliases', () => {
  test('a new workspace gets its name and name_alt, with their script', async () => {
    const id = await create('مطبخ زايد', 'Zayed Kitchen');
    expect(await aliasesOf(id)).toEqual([
      {
        alias: 'Zayed Kitchen',
        alias_norm: 'zayed kitchen',
        script: 'latn',
        source: 'user',
        weight: 1,
        workspace_id: id,
        expires_at: null,
      },
      expect.objectContaining({ alias: 'مطبخ زايد', script: 'arab', expires_at: null }),
    ]);
  });

  test('a Franco name is stored as typed and tagged franco', async () => {
    const id = await create('el mat3am');
    expect(await aliasesOf(id)).toEqual([
      expect.objectContaining({ alias: 'el mat3am', alias_norm: 'el mat3am', script: 'franco' }),
    ]);
  });

  test('a name_alt that folds to the name is one alias', async () => {
    const id = await create('المطعّم', 'المطعم ');
    expect((await aliasesOf(id)).map(({ alias }) => alias)).toEqual(['المطعّم']);
  });

  test('a renamed workspace keeps its old name for 90 days, and a name that comes back stays', async () => {
    const id = await create('ورشة النجارة');
    const renamed = new Date('2026-12-20T08:00:00.000Z');
    await run(updateWorkspace, { id, patch: { name: 'ورشة الأثاث' } }, renamed);
    const expires = new Date(renamed.getTime() + RENAMED_ALIAS_DAYS * DAY_MS);
    expect(await aliasesOf(id)).toEqual([
      expect.objectContaining({ alias: 'ورشة الأثاث', expires_at: null }),
      expect.objectContaining({ alias: 'ورشة النجارة', expires_at: expires }),
    ]);

    await run(updateWorkspace, { id, patch: { name: 'ورشة النجاره' } }, new Date());
    expect(await aliasesOf(id)).toEqual([
      expect.objectContaining({ alias: 'ورشة الأثاث', expires_at: expect.any(Date) as Date }),
      // The same folded name: its row is renewed with the new spelling.
      expect.objectContaining({ alias: 'ورشة النجاره', expires_at: null }),
    ]);
  });

  test('clearing name_alt ages it like an old name; other edits leave the aliases', async () => {
    const id = await create('المصنع', 'The Factory');
    await run(updateWorkspace, { id, patch: { color: 'teal' } }, new Date());
    await run(archiveWorkspace, { id }, new Date());
    expect((await aliasesOf(id)).every(({ expires_at }) => expires_at === null)).toBe(true);

    await run(updateWorkspace, { id, patch: { name_alt: null } }, new Date());
    expect(await aliasesOf(id)).toEqual([
      expect.objectContaining({ alias: 'The Factory', expires_at: expect.any(Date) as Date }),
      expect.objectContaining({ alias: 'المصنع', expires_at: null }),
    ]);
  });

  test('a refused command writes no alias', async () => {
    const id = await create('الوكالة');
    await expect(
      run(createWorkspace, { id: testId(999), sort_key: 'z9', name: 'الوكاله' }, new Date()),
    ).rejects.toThrow();
    expect(await aliasesOf(testId(999))).toEqual([]);
    expect(await aliasesOf(id)).toHaveLength(1);
  });

  test('an insert outside a command, as at sign-up, writes the aliases once', async () => {
    const row = { id: testId(990), tenant_id: A, name: 'شخصي', name_alt: 'Personal' };
    const options = { tenantId: A, now: new Date(), newId };
    await db.withTenant(session, async (tx) => {
      await tx.insert(workspaces).values(
        withNameNorm({
          ...row,
          kind: 'personal',
          sort_key: 'a0',
          created_by: { kind: 'system' },
        }),
      );
      await writeAliases(tx, 'workspaces', row, NEW_ROW, options);
      await writeAliases(tx, 'workspaces', row, NEW_ROW, options);
    });
    expect((await aliasesOf(row.id)).map(({ alias, script }) => [alias, script])).toEqual([
      ['Personal', 'latn'],
      ['شخصي', 'arab'],
    ]);
  });
});
