// SPDX-License-Identifier: AGPL-3.0-only
import {
  addPersonAlias,
  aliasNormOf,
  type AnyCommand,
  archiveWorkspace,
  COMMANDS,
  createPerson,
  createWorkspace,
  deletePerson,
  RENAMED_ALIAS_DAYS,
  removePersonAlias,
  restorePerson,
  updatePerson,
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

describe('[F4.4] the names of a person are aliases, folded as person names (T4.4-03)', () => {
  let person = 500;
  const createPersonNamed = async (display_name: string, name_alt?: string) => {
    const id = testId(person++);
    await run(createPerson, { id, display_name, name_alt }, new Date());
    return id;
  };
  /** The aliases that route at `now`: without an end, or with one to come. */
  const routing = async (id: string, now = new Date()) =>
    (await aliasesOf(id))
      .filter(({ expires_at }) => expires_at === null || expires_at > now)
      .map(({ alias }) => alias)
      .sort();

  test('[F4.4-AC1] the name, name_alt and the kunya are aliases, tenant-wide, with their script', async () => {
    const id = await createPersonNamed('الحاج حسن أبو علي', 'Hassan');
    const rows = await aliasesOf(id);
    expect(
      rows.map(({ alias, alias_norm, script, workspace_id }) => [
        alias,
        alias_norm,
        script,
        workspace_id,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['الحاج حسن أبو علي', aliasNormOf('person', 'الحاج حسن أبو علي'), 'arab', null],
        ['أبو علي', aliasNormOf('person', 'أبو علي'), 'arab', null],
        ['Hassan', aliasNormOf('person', 'Hassan'), 'latn', null],
      ]),
    );
    expect(rows).toHaveLength(3);
  });

  test('[F4.4-AC1] "الواد حسن", "Hassan", "7assan" and "حَسَن" find the same person by alias_norm', async () => {
    const id = await createPersonNamed('حسن');
    for (const alias of ['الواد حسن', 'Hassan', '7assan']) {
      await run(addPersonAlias, { id, alias }, new Date());
    }
    const found = async (spoken: string) =>
      db.withTenant(session, async (tx) =>
        (
          await tx
            .select({ entity_id: entity_aliases.entity_id })
            .from(entity_aliases)
            .where(eq(entity_aliases.alias_norm, aliasNormOf('person', spoken)))
        ).map(({ entity_id }) => entity_id),
      );
    for (const spoken of ['الواد حسن', 'Hassan', '7assan', 'حَسَن', 'الاستاذ حسن']) {
      expect(await found(spoken), spoken).toContain(id);
    }
    // «الواد حسن» is «حسن» once the title is gone: one row.
    expect(await routing(id)).toEqual(['7assan', 'Hassan', 'حسن']);
  });

  test('a rename keeps the old name 90 days, and a removed alias ends at once', async () => {
    const id = await createPersonNamed('كريم بتاع الألوميتال');
    const now = new Date();
    await run(updatePerson, { id, patch: { display_name: 'كريم الألوميتال' } }, now);
    const old = (await aliasesOf(id)).find(({ alias }) => alias === 'كريم بتاع الألوميتال');
    expect(old?.expires_at?.getTime()).toBe(now.getTime() + RENAMED_ALIAS_DAYS * DAY_MS);
    await run(addPersonAlias, { id, alias: 'Karim' }, now);
    const later = new Date(now.getTime() + 1000);
    await run(removePersonAlias, { id, alias: 'karim' }, later);
    expect(await routing(id, new Date(later.getTime() + 1))).toEqual([
      'كريم الألوميتال',
      'كريم بتاع الألوميتال',
    ]);
    // A name of the person stays its alias.
    await expect(
      run(removePersonAlias, { id, alias: 'كريم الألوميتال' }, new Date()),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
  });

  test.each(['people.restore', 'the undo of the delete'])(
    'a renamed person deleted and brought back by %s keeps the 90 days of the old name',
    async (how) => {
      const id = await createPersonNamed('اسم قديم');
      const renamed = new Date();
      await run(updatePerson, { id, patch: { display_name: 'اسم جديد' } }, renamed);
      const end = renamed.getTime() + RENAMED_ALIAS_DAYS * DAY_MS;
      const deleted = new Date(renamed.getTime() + 1000);
      const group = await db.withTenant(session, (tx) =>
        runCommand(tx, deletePerson, { id }, { session, origin, now: deleted, newId }),
      );
      expect(group).toBeDefined();
      // Neither name routes to the deleted person by its own row's end: the new name ends now, the old one keeps its end.
      expect(await routing(id, new Date(deleted.getTime() + 1))).toEqual(['اسم قديم']);
      const restored = new Date(deleted.getTime() + 1000);
      if (how === 'people.restore') {
        await run(restorePerson, { id }, restored);
      } else {
        const inverse = deletePerson.invert?.({
          entity_type: 'people',
          entity_id: id,
          before: { deleted_at: null },
          after: { deleted_at: deleted.toISOString() },
        });
        const command = COMMANDS.find(({ name }) => name === inverse?.name);
        if (!command || !inverse) throw new Error('No inverse');
        await run(command, inverse.args, restored);
      }
      const rows = await aliasesOf(id);
      expect(rows.find(({ alias }) => alias === 'اسم قديم')?.expires_at?.getTime()).toBe(end);
      expect(rows.find(({ alias }) => alias === 'اسم جديد')?.expires_at).toBeNull();
    },
  );

  test('adding an old name in its 90 days makes it stay', async () => {
    const id = await createPersonNamed('حمادة القديم');
    await run(updatePerson, { id, patch: { display_name: 'حمادة' } }, new Date());
    await run(addPersonAlias, { id, alias: 'حمادة القديم' }, new Date());
    expect(
      (await aliasesOf(id)).find(({ alias }) => alias === 'حمادة القديم')?.expires_at,
    ).toBeNull();
  });

  test('[F4.4 Behavior 8] a deleted person routes no more, and the restore brings every alias back', async () => {
    const id = await createPersonNamed('سيد السباك');
    await run(addPersonAlias, { id, alias: 'عم سيد الكبير' }, new Date());
    const deleted = new Date(Date.now() + 2000);
    await run(deletePerson, { id }, deleted);
    expect(await routing(id, new Date(deleted.getTime() + 1))).toEqual([]);
    // The added alias comes back with the names.
    const restored = new Date(deleted.getTime() + 2000);
    await run(restorePerson, { id }, restored);
    expect(await routing(id, new Date(restored.getTime() + 1))).toEqual([
      'سيد السباك',
      'عم سيد الكبير',
    ]);
  });
});
