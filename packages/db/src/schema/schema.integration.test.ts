// SPDX-License-Identifier: AGPL-3.0-only
import { SYSTEM_TENANT_ID, type VocabularyTerm } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { asc, eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { withNameNorm } from '../commands/repo.js';
import { migrate } from '../migrate.js';
import { seed } from '../seed.js';
import {
  auth_verifications,
  devices,
  people,
  person_workspaces,
  tenants,
  user_settings,
  users,
  workspaces,
} from './index.js';

const [A, B, USER_A, USER_B] = [testId(1), testId(2), testId(3), testId(4)] as const;

let postgres: TestPostgres;
let ownerUrl: string;
let client: pg.Client;
let db: NodePgDatabase;

beforeAll(async () => {
  postgres = await startPostgres();
  ({ ownerUrl } = await postgres.createDatabase());
  await migrate(ownerUrl);
  client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  db = drizzle(client);
  await db.insert(tenants).values([
    { id: A, name: 'A' },
    { id: B, name: 'B' },
  ]);
  const user = {
    display_name: 'منى',
    locale: 'ar',
    timezone: 'Africa/Cairo',
    role: 'owner',
  } as const;
  await db.insert(users).values([
    { ...user, id: USER_A, tenant_id: A, email: 'mona@example.com' },
    { ...user, id: USER_B, tenant_id: B, email: 'mona@example.com' },
  ]);
}, 120_000);
afterAll(async () => {
  await client.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Drizzle wraps the database's error, which names the violated constraint. */
const violates = async (query: PromiseLike<unknown>, constraint: string) => {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect((error as Error | undefined)?.cause).toMatchObject({ constraint });
};

const device = {
  tenant_id: A,
  user_id: USER_A,
  platform: 'ios',
  form_factor: 'phone',
  locale: 'ar',
} as const;
const workspace = {
  tenant_id: A,
  kind: 'business',
  created_by: { kind: 'system' },
  sort_key: 'a0',
} as const;

test('a row cannot point to a user of another tenant', async () => {
  await violates(
    db.insert(devices).values({ ...device, id: testId(10), user_id: USER_B }),
    'devices_user_fk',
  );
});

test('an email is unique in its tenant, whatever its case', async () => {
  await violates(
    db.insert(users).values({
      id: testId(11),
      tenant_id: A,
      email: 'MONA@example.com',
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role: 'member',
    }),
    'users_tenant_id_email_key',
  );
});

test('the system tenant exists and cannot have users', async () => {
  expect(await db.select().from(tenants).where(eq(tenants.id, SYSTEM_TENANT_ID))).toHaveLength(1);
  await violates(
    db.update(users).set({ tenant_id: SYSTEM_TENANT_ID }).where(eq(users.id, USER_A)),
    'users_system_tenant_check',
  );
});

test('only devices that do not sync have a credential', async () => {
  const credential_hash = Buffer.from('hash');
  await violates(
    db.insert(devices).values({ ...device, id: testId(12), credential_hash }),
    'devices_credential_check',
  );
  await violates(
    db.insert(devices).values({ ...device, id: testId(12), scope: 'capture', credential_hash }),
    'devices_capture_kind_check',
  );
  await db.insert(devices).values({
    ...device,
    id: testId(12),
    scope: 'capture',
    capture_kind: 'watch',
    credential_hash,
  });
});

test('an email has one active sign-in request at a time', async () => {
  const request = {
    tenant_id: SYSTEM_TENANT_ID,
    email: 'mona@example.com',
    purpose: 'magic_link',
    expires_at: new Date('2026-12-19T10:15:00Z'),
  } as const;
  await db
    .insert(auth_verifications)
    .values({ ...request, id: testId(13), token_hash: Buffer.from('1') });
  const second = { ...request, id: testId(14), token_hash: Buffer.from('2') };
  await violates(db.insert(auth_verifications).values(second), 'auth_verifications_active_key');
  await db.update(auth_verifications).set({ consumed_at: new Date() });
  await db.insert(auth_verifications).values(second);
});

test('a request to change the email belongs to a user', async () => {
  const request = {
    id: testId(17),
    tenant_id: A,
    email: 'new@example.com',
    purpose: 'email_change',
    token_hash: Buffer.from('3'),
    expires_at: new Date('2026-12-19T10:15:00Z'),
  } as const;
  await violates(db.insert(auth_verifications).values(request), 'auth_verifications_user_check');
  await db.insert(auth_verifications).values({ ...request, user_id: USER_A });
});

test('workspaces accept a valid work week, and a name again after deletion', async () => {
  const [id, name] = [testId(15), 'Café'];
  await violates(
    db.insert(workspaces).values(withNameNorm({ ...workspace, id, name, work_days: [7] })),
    'workspaces_work_days_check',
  );
  await violates(
    db.insert(workspaces).values(withNameNorm({ ...workspace, id, name, work_days: [] })),
    'workspaces_work_days_check',
  );
  await db
    .insert(workspaces)
    .values(withNameNorm({ ...workspace, id, name, work_days: [0, 1, 2, 3, 4] }));
  const again = { ...workspace, id: testId(16), name: 'café' };
  await violates(
    db.insert(workspaces).values(withNameNorm(again)),
    'workspaces_tenant_id_name_key',
  );
  await db.update(workspaces).set({ deleted_at: new Date() }).where(eq(workspaces.id, id));
  await db.insert(workspaces).values(withNameNorm(again));
});

test('[F4.1-AC1] a tenant has one Personal workspace, which cannot be archived or deleted', async () => {
  const personal = { ...workspace, kind: 'personal', name: 'شخصي' } as const;
  const id = testId(40);
  await db.insert(workspaces).values(withNameNorm({ ...personal, id }));
  await violates(
    db.insert(workspaces).values(withNameNorm({ ...personal, id: testId(41), name: 'Personal' })),
    'workspaces_tenant_id_personal_key',
  );
  for (const change of [
    { archived_at: new Date() },
    { deleted_at: new Date() },
    // Made a business first, it could be deleted: the trigger of migration 0019 refuses that.
    { kind: 'business', deleted_at: new Date() },
    { kind: 'business' },
  ] as const) {
    await violates(
      db.update(workspaces).set(change).where(eq(workspaces.id, id)),
      'workspaces_personal_check',
    );
  }
  // Renaming and recoloring stay allowed.
  await db.update(workspaces).set({ name: 'أنا', color: 'pink' }).where(eq(workspaces.id, id));
});

test('workspace names have 1 to 60 characters, and the vocabulary at most 200 terms', async () => {
  const id = testId(42);
  for (const name of ['', 'م'.repeat(61)]) {
    await violates(
      db.insert(workspaces).values(withNameNorm({ ...workspace, id, name })),
      'workspaces_name_check',
    );
  }
  await violates(
    db.insert(workspaces).values(withNameNorm({ ...workspace, id, name: 'x', name_alt: '' })),
    'workspaces_name_check',
  );
  const term: VocabularyTerm = { term: 'مورد', variants: [], kind: 'jargon' };
  await violates(
    db.insert(workspaces).values(
      withNameNorm({
        ...workspace,
        id,
        name: 'x',
        vocabulary: Array.from({ length: 201 }, () => term),
      }),
    ),
    'workspaces_vocabulary_check',
  );
  await db.insert(workspaces).values(
    withNameNorm({
      ...workspace,
      id,
      name: 'م'.repeat(60),
      vocabulary: Array.from({ length: 200 }, () => term),
    }),
  );
});

const person = { tenant_id: A, display_name: 'حسن', created_by: { kind: 'system' } } as const;

test('a person has a name of 1 to 100 characters, and a phone, WhatsApp id and email of their shape', async () => {
  const id = testId(50);
  const refused: [Partial<typeof people.$inferInsert>, string][] = [
    [{ display_name: '' }, 'people_name_check'],
    [{ display_name: 'ح'.repeat(101) }, 'people_name_check'],
    [{ name_alt: '' }, 'people_name_check'],
    // What the user typed is parsed by core first (T4.4-02): only E.164 arrives here.
    [{ phone_e164: '01012345678' }, 'people_phone_e164_check'],
    [{ phone_e164: '+2010 1234 5678' }, 'people_phone_e164_check'],
    [{ wa_id: '+201012345678' }, 'people_wa_id_check'],
    [{ email: 'hassan' }, 'people_email_check'],
  ];
  for (const [change, constraint] of refused) {
    await violates(db.insert(people).values({ ...person, id, ...change }), constraint);
  }
  await db.insert(people).values({
    ...person,
    id,
    display_name: 'ح'.repeat(100),
    name_alt: 'Hassan',
    phone_e164: '+201012345678',
    wa_id: '201012345678',
    email: 'hassan@example.com',
  });
  const [row] = await db.select().from(people).where(eq(people.id, id));
  expect(row?.relationship).toBe('other');
});

test('a person is linked to a workspace once, and only to a workspace of the tenant', async () => {
  const [personId, workspaceId, otherWorkspace] = [testId(51), testId(52), testId(53)];
  await db.insert(people).values({ ...person, id: personId });
  await db
    .insert(workspaces)
    .values([
      withNameNorm({ ...workspace, id: workspaceId, name: 'المخزن' }),
      withNameNorm({ ...workspace, id: otherWorkspace, tenant_id: B, name: 'المخزن' }),
    ]);
  const link = {
    tenant_id: A,
    person_id: personId,
    workspace_id: workspaceId,
    role_title: 'مدير الفرع',
    created_by: { kind: 'system' },
  } as const;
  await db.insert(person_workspaces).values({ ...link, id: testId(54) });
  // A removed link comes back as the same row (§2.3): another row for the pair is refused.
  await db
    .update(person_workspaces)
    .set({ deleted_at: new Date() })
    .where(eq(person_workspaces.id, testId(54)));
  await violates(
    db.insert(person_workspaces).values({ ...link, id: testId(55) }),
    'person_workspaces_tenant_id_person_id_workspace_id_key',
  );
  await violates(
    db.insert(person_workspaces).values({ ...link, id: testId(55), workspace_id: otherWorkspace }),
    'person_workspaces_workspace_fk',
  );
  await violates(
    db.insert(person_workspaces).values({ ...link, id: testId(55), tenant_id: B }),
    'person_workspaces_person_fk',
  );
  await violates(
    db.insert(person_workspaces).values({ ...link, id: testId(55), role_title: '' }),
    'person_workspaces_role_title_check',
  );
  // The test of the sort order lists every workspace of tenant B.
  await db.delete(workspaces).where(eq(workspaces.id, otherWorkspace));
});

test('workspaces sort by bytes, as on the devices', async () => {
  const keys = ['a1', 'Zz', 'aB', 'ab'];
  await db
    .insert(workspaces)
    .values(
      keys.map((sort_key, n) =>
        withNameNorm({ ...workspace, tenant_id: B, id: testId(20 + n), name: `${n}`, sort_key }),
      ),
    );
  const rows = await db
    .select({ key: workspaces.sort_key })
    .from(workspaces)
    .where(eq(workspaces.tenant_id, B))
    .orderBy(asc(workspaces.sort_key));
  expect(rows.map(({ key }) => key)).toEqual([...keys].sort());
});

test('settings keep the city, not an exact position', async () => {
  const [row] = await db
    .insert(user_settings)
    .values({
      id: testId(30),
      tenant_id: A,
      user_id: USER_A,
      locale: 'ar',
      timezone: 'Africa/Cairo',
      location_lat: 30.04442,
      location_lng: 31.235712,
    })
    .returning();
  expect(row).toMatchObject({
    location_lat: 30.04,
    location_lng: 31.24,
    numerals: 'latn',
    religious_features_enabled: null,
    address_gender: null,
    time_prefs: { v: 1 },
  });
});

test('the server sets updated_at on every table that has it', async () => {
  const past = new Date('2020-01-01T00:00:00Z');
  const [row] = await db
    .update(tenants)
    .set({ name: 'A2', updated_at: past })
    .where(eq(tenants.id, A))
    .returning();
  expect(row?.updated_at.getTime()).toBeGreaterThan(past.getTime());

  const { rows } = await client.query(`
    SELECT c.table_name FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.column_name = 'updated_at' AND NOT EXISTS (
      SELECT FROM information_schema.triggers t
      WHERE t.event_object_table = c.table_name AND t.trigger_name = 'set_updated_at')`);
  expect(rows).toEqual([]);
});

test('sample data can be added twice and keeps changes', async () => {
  await seed(ownerUrl);
  await db.update(workspaces).set({ color: 'slate' }).where(eq(workspaces.name, 'Toctive'));
  await seed(ownerUrl);
  const rows = await db
    .select({ name: workspaces.name, color: workspaces.color })
    .from(workspaces)
    .innerJoin(tenants, eq(tenants.id, workspaces.tenant_id))
    .where(eq(tenants.synthetic, true))
    .orderBy(asc(workspaces.sort_key));
  expect(rows).toMatchObject([
    { name: 'مطعم زايد' },
    { name: 'Toctive', color: 'slate' },
    { name: 'شخصي' },
  ]);
});
