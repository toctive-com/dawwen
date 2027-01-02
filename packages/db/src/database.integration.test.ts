// SPDX-License-Identifier: AGPL-3.0-only
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  type AuthDatabase,
  createAuthDatabase,
  createDatabase,
  type Database,
  DatabaseError,
} from './database.js';
import { withNameNorm } from './commands/repo.js';
import { migrate } from './migrate.js';
import { TABLES } from './registry.js';
import { syncedTables } from './replication.js';
import {
  action_groups,
  action_log,
  ai_model_catalog,
  ai_task_config,
  ai_usage,
  auth_identities,
  auth_passkeys,
  auth_sessions,
  auth_verifications,
  briefs,
  calendar_accounts,
  calendar_events,
  calendar_links,
  calendar_overrides,
  calendars,
  capture_requests,
  captures,
  corrections,
  devices,
  entity_aliases,
  extraction_reviews,
  focus_sessions,
  idempotency_keys,
  item_field_locks,
  item_occurrence_overrides,
  item_people,
  item_postponements,
  item_tags,
  items,
  memory_facts,
  notification_deliveries,
  notifications,
  people,
  person_workspaces,
  project_groups,
  projects,
  reminders,
  scheduled_runs,
  security_events,
  sync_commands,
  tags,
  tenant_secrets,
  tenants,
  time_entries,
  user_settings,
  users,
  workspaces,
} from './schema/index.js';

const [A, B] = [testId(1), testId(2)];

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
let auth: AuthDatabase;
let ops: Database;
let replication: pg.Client;
let appUrl: string;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  appUrl = urls.appUrl;
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  for (const [n, tenant_id] of [A, B].entries()) await addTenant(n, tenant_id);
  // One connection, so each transaction gets the connection of the one before it.
  const options = { max: 1, onError: () => undefined };
  app = createDatabase(urls.appUrl, options);
  auth = createAuthDatabase(urls.authUrl, options);
  ops = createDatabase(urls.opsUrl, options);
  replication = new pg.Client({ connectionString: urls.replicationUrl });
  await replication.connect();
}, 120_000);
afterAll(async () => {
  await Promise.all([app.close(), auth.close(), ops.close(), owner.end(), replication.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** One row in every table, as the owner of the tables, who is not subject to the policies. */
async function addTenant(n: number, tenant_id: string): Promise<void> {
  const db = drizzle(owner);
  const id = testId(100 + n);
  const user_id = id;
  const bytes = Buffer.from([n]);
  const later = new Date('2030-01-01T00:00:00Z');
  await db.insert(tenants).values({ id: tenant_id, name: `${n}` });
  await db.insert(users).values({
    id,
    tenant_id,
    email: 'mona@example.com',
    display_name: 'منى',
    locale: 'ar',
    timezone: 'Africa/Cairo',
    role: 'owner',
  });
  await db
    .insert(devices)
    .values({ id, tenant_id, user_id, platform: 'ios', form_factor: 'phone', locale: 'ar' });
  await db.insert(auth_sessions).values({
    id,
    tenant_id,
    user_id,
    device_id: id,
    refresh_token_hash: bytes,
    expires_at: later,
  });
  await db
    .insert(auth_passkeys)
    .values({ id, tenant_id, user_id, credential_id: bytes, public_key: bytes });
  await db
    .insert(auth_identities)
    .values({ id, tenant_id, user_id, provider: 'google', provider_subject: `subject-${n}` });
  await db.insert(auth_verifications).values({
    id,
    tenant_id,
    email: 'mona@example.com',
    purpose: 'magic_link',
    token_hash: bytes,
    expires_at: later,
  });
  await db
    .insert(user_settings)
    .values({ id, tenant_id, user_id, locale: 'ar', timezone: 'Africa/Cairo' });
  await db
    .insert(idempotency_keys)
    .values({ tenant_id, key: 'k', route: 'r', request_hash: bytes });
  await db
    .insert(tenant_secrets)
    .values({ id, tenant_id, kind: 'smtp', ciphertext: bytes, dek_wrapped: bytes, key_version: 1 });
  await db
    .insert(security_events)
    .values({ id, tenant_id, kind: 'auth.sign_in', outcome: 'success' });
  await db.insert(workspaces).values(
    withNameNorm({
      id,
      tenant_id,
      name: 'مطعم',
      kind: 'business',
      sort_key: 'a0',
      created_by: { kind: 'system' },
    }),
  );
  await db
    .insert(people)
    .values({ id, tenant_id, display_name: 'حسن', created_by: { kind: 'system' } });
  await db.insert(person_workspaces).values({
    id,
    tenant_id,
    person_id: id,
    workspace_id: id,
    created_by: { kind: 'system' },
  });
  const created_by = { kind: 'system' } as const;
  const place = { id, tenant_id, workspace_id: id, sort_key: 'a0', created_by };
  await db.insert(project_groups).values({ ...place, name: 'الفروع' });
  await db.insert(projects).values({ ...place, group_id: id, name: 'فرع التجمع' });
  await db.insert(tags).values({ id, tenant_id, name: 'ضرايب', name_norm: 'ضرايب', created_by });
  await db
    .insert(items)
    .values({ ...place, project_id: id, type: 'task', status: 'todo', title: 'كلم المحاسب' });
  await db.insert(item_tags).values({ id, tenant_id, item_id: id, tag_id: id });
  await db
    .insert(item_people)
    .values({ id, tenant_id, item_id: id, person_id: id, role: 'assignee' });
  await db
    .insert(item_postponements)
    .values({ id, tenant_id, item_id: id, from_date: '2026-12-29', source: 'ui' });
  await db.insert(item_field_locks).values({ id, tenant_id, item_id: id, field: 'priority' });
  await db
    .insert(item_occurrence_overrides)
    .values({ id, tenant_id, item_id: id, original_start: later, cancelled: true });
  await db
    .insert(reminders)
    .values({ id, tenant_id, item_id: id, fire_at: later, rule: 'absolute' });
  await db.insert(focus_sessions).values({
    id,
    tenant_id,
    user_id,
    item_id: id,
    workspace_id: id,
    device_id: id,
    mode: 'focus',
    started_at: later,
  });
  await db.insert(time_entries).values({
    id,
    tenant_id,
    user_id,
    workspace_id: id,
    item_id: id,
    focus_session_id: id,
    started_at: later,
    ended_at: new Date(later.getTime() + 60_000),
    source: 'focus',
  });
  await db.insert(scheduled_runs).values({ id, tenant_id, user_id, rule_id: id, kind: 'reminder' });
  await db.insert(captures).values({
    id,
    tenant_id,
    user_id,
    source: 'app_text',
    kind: 'text',
    recorded_at: later,
    raw_text: 'كلم حسن',
  });
  await db
    .insert(notifications)
    .values({ id, tenant_id, user_id, kind: 'reminder', dedupe_key: `reminder:${id}` });
  await db.insert(briefs).values({
    id,
    tenant_id,
    user_id,
    date: '2026-12-29',
    locale: 'ar',
    status: 'text_only',
  });
  await db.insert(calendar_accounts).values({
    id,
    tenant_id,
    user_id,
    provider: 'google',
    account_email: 'mona@example.com',
    secret_id: id,
  });
  await db.insert(calendars).values({
    id,
    tenant_id,
    user_id,
    account_id: id,
    external_id: 'primary',
    name: 'الشغل',
    workspace_id: id,
  });
  await db.insert(calendar_events).values({
    id,
    tenant_id,
    user_id,
    calendar_id: id,
    workspace_id: id,
    provider_event_id: 'event-1',
    title: 'اجتماع المورد',
    start_at: later,
    end_at: later,
    organizer_is_self: false,
    promoted_item_id: id,
  });
  await db.insert(calendar_links).values({
    id,
    tenant_id,
    user_id,
    calendar_id: id,
    item_id: id,
    external_event_id: 'event-1',
    origin: 'external',
  });
  await db
    .insert(notification_deliveries)
    .values({ id, tenant_id, notification_id: id, device_id: id, channel: 'push', status: 'sent' });
  await db.insert(extraction_reviews).values({
    id,
    tenant_id,
    user_id,
    extraction_item_id: id,
    decision: 'accept',
    command_id: id,
  });
  await db
    .insert(capture_requests)
    .values({ id, tenant_id, user_id, capture_id: id, kind: 'needs_review', command_id: id });
  await db.insert(entity_aliases).values({
    id,
    tenant_id,
    workspace_id: id,
    entity_type: 'workspace',
    entity_id: id,
    alias: 'مطعم',
    alias_norm: 'مطعم',
    script: 'arab',
    source: 'user',
  });
  await db.insert(memory_facts).values({
    id,
    tenant_id,
    user_id,
    subject_type: 'workspace',
    subject_id: id,
    workspace_id: id,
    fact: 'بيقفل بدري يوم الجمعة',
    source_item_id: id,
    created_by: { kind: 'pipeline' },
  });
  const actor = { kind: 'system' } as const;
  await db.insert(calendar_overrides).values({
    id,
    tenant_id,
    workspace_id: id,
    kind: 'company_day_off',
    name: 'جرد',
    start_date: '2027-01-14',
    end_date: '2027-01-14',
    source: 'user',
    created_by: actor,
  });
  await db
    .insert(action_groups)
    .values({ id, tenant_id, user_id, actor, source: 'ui', created_at: later });
  await db.insert(corrections).values({
    id,
    tenant_id,
    workspace_id: id,
    item_id: id,
    action_group_id: id,
    field: 'workspace',
    ai_value: id,
    user_value: id,
    context_snippet: 'طلبية الكراتين',
  });
  await db.insert(action_log).values({
    id,
    tenant_id,
    user_id,
    group_id: id,
    seq: 0,
    command: 'workspace.update',
    entity_type: 'workspace',
    entity_id: id,
    after: {},
    at: later,
  });
  await db.insert(sync_commands).values({
    id,
    tenant_id,
    user_id,
    device_id: id,
    name: 'settings.update',
    v: 1,
    build_id: 'ios-1',
    args_hash: 'h',
    client_seq: 1,
    issued_at: later,
    sent_at: later,
    received_at: later,
    offline_delay_ms: 0,
    status: 'applied',
    action_group_id: id,
  });
  await db.insert(ai_model_catalog).values({ ...model, id, tenant_id });
  await db
    .insert(ai_task_config)
    .values({ id, tenant_id, task_key: 'extract.items', updated_by: user_id });
  await db.insert(ai_usage).values({
    id,
    tenant_id,
    user_id,
    task_key: 'extract.items',
    config_hash: 'h',
    prompt_version: '1',
    requested_chain: ['test/model'],
    latency_ms: 1,
    zdr: false,
    third_party: false,
    status: 'done',
  });
}

const model = {
  model_id: 'test/model',
  kind: 'chat',
  path: 'chat',
  capabilities: ['chat'] as string[],
  price: {},
  has_batch: false,
  has_zdr: false,
  first_seen: new Date('2026-12-20T00:00:00Z'),
  last_seen: new Date('2026-12-20T00:00:00Z'),
} as const;

const DENIED = '42501';

const workspace = {
  name: 'شركة',
  name_norm: 'شركه',
  kind: 'business',
  sort_key: 'a1',
  created_by: { kind: 'system' },
} as const;

test('a row cannot be added to another tenant, or moved to it', async () => {
  await expect(
    app.withTenant({ tenantId: A }, (tx) =>
      tx.insert(workspaces).values({ ...workspace, id: testId(200), tenant_id: B }),
    ),
  ).rejects.toMatchObject({ code: DENIED });
  await expect(
    app.withTenant({ tenantId: A }, (tx) => tx.update(workspaces).set({ tenant_id: B })),
  ).rejects.toMatchObject({ code: DENIED });
});

test('every tenant reads the models of the system tenant, and only the jobs write them', async () => {
  const shared = {
    ...model,
    id: testId(300),
    tenant_id: SYSTEM_TENANT_ID,
  };
  const system = { tenantId: SYSTEM_TENANT_ID };
  const insert = (db: Database, scope: { tenantId: string }) =>
    db.withTenant(scope, (tx) => tx.insert(ai_model_catalog).values(shared));
  await expect(insert(app, system)).rejects.toMatchObject({ code: DENIED });
  await expect(insert(ops, { tenantId: A })).rejects.toMatchObject({ code: DENIED });
  await insert(ops, system);

  const tenants = await app.withTenant({ tenantId: A }, (tx) =>
    tx.select({ tenant: ai_model_catalog.tenant_id }).from(ai_model_catalog),
  );
  expect(tenants.map(({ tenant }) => tenant).sort()).toEqual([SYSTEM_TENANT_ID, A]);
});

test('a failed transaction writes nothing', async () => {
  await expect(
    app.withTenant({ tenantId: A }, async (tx) => {
      await tx.insert(workspaces).values({ ...workspace, id: testId(201), tenant_id: A });
      throw new Error('stop');
    }),
  ).rejects.toThrow('stop');
  expect(await app.withTenant({ tenantId: A }, (tx) => tx.select().from(workspaces))).toHaveLength(
    1,
  );
});

test('without a tenant, a query fails, also on a connection that had one', async () => {
  const client = new pg.Client({ connectionString: appUrl });
  await client.connect();
  try {
    await expect(client.query('SELECT * FROM workspaces')).rejects.toThrow(/app\.tenant_id/);
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [A]);
    expect((await client.query('SELECT * FROM workspaces')).rowCount).toBe(1);
    await client.query('COMMIT');
    await expect(client.query('SELECT * FROM workspaces')).rejects.toThrow(/uuid/);
    expect((await client.query('SELECT * FROM users')).rowCount).toBe(0);
  } finally {
    await client.end();
  }
});

test('the scope is checked before the database sees it', async () => {
  const work = () => Promise.resolve('ran');
  await expect(app.withTenant({ tenantId: '' }, work)).rejects.toThrow('tenantId is not a UUID');
  await expect(app.withTenant({ tenantId: A, userId: 'x' }, work)).rejects.toThrow('userId');
  await expect(app.withTenant({ tenantId: A, userId: testId(100) }, work)).resolves.toBe('ran');
});

test('parallel work for two tenants does not mix', async () => {
  const shared = createDatabase(appUrl, { max: 3, onError: () => undefined });
  try {
    const seen = await Promise.all(
      Array.from({ length: 60 }, async (_, n) => {
        const tenantId = n % 2 ? A : B;
        const rows = await shared.withTenant({ tenantId }, (tx) =>
          tx.select({ tenant: workspaces.tenant_id }).from(workspaces),
        );
        return rows.length === 1 && rows[0]?.tenant === tenantId;
      }),
    );
    expect(seen.every(Boolean)).toBe(true);
  } finally {
    await shared.close();
  }
});

test('sign-in finds the users of an email, and nothing else', async () => {
  const find = (key: string) =>
    auth.withLookup(key, (tx) => tx.select({ tenant: users.tenant_id }).from(users));
  expect((await find('MONA@example.com')).map(({ tenant }) => tenant).sort()).toEqual([A, B]);
  expect(await find('other@example.com')).toEqual([]);
  expect(await find('')).toEqual([]);
  expect(await find('%')).toEqual([]);
});

test('sign-in finds passkeys, external accounts and emailed links by their key', async () => {
  const count = (key: string, table: typeof auth_passkeys | typeof auth_identities) =>
    auth.withLookup(key, (tx) => tx.$count(table));
  expect(await count('01', auth_passkeys)).toBe(1);
  expect(await count('02', auth_passkeys)).toBe(0);
  expect(await count('subject-1', auth_identities)).toBe(1);
  expect(await count('subject', auth_identities)).toBe(0);
  expect(await auth.withLookup('00', (tx) => tx.$count(auth_verifications))).toBe(1);
});

test('a lookup cannot write, and cannot read tables with a tenant only', async () => {
  await expect(
    auth.withLookup('mona@example.com', (tx) => tx.update(users).set({ display_name: 'x' })),
  ).rejects.toMatchObject({ code: '25006' });
  await expect(
    auth.withLookup('mona@example.com', (tx) => tx.select().from(devices)),
  ).rejects.toBeInstanceOf(DatabaseError);
});

test('the main application role has no access to sign-in data', async () => {
  for (const table of [auth_sessions, auth_passkeys, auth_identities, auth_verifications]) {
    await expect(app.withTenant({ tenantId: A }, (tx) => tx.$count(table))).rejects.toMatchObject({
      code: DENIED,
    });
  }
});

test('the audit trail can only grow, except for retention', async () => {
  const change = (tx: Parameters<Parameters<Database['withTenant']>[1]>[0]) =>
    tx.update(security_events).set({ outcome: 'failure' });
  await expect(app.withTenant({ tenantId: A }, change)).rejects.toMatchObject({ code: DENIED });
  await expect(ops.withTenant({ tenantId: A }, change)).rejects.toMatchObject({ code: DENIED });
  await expect(
    app.withTenant({ tenantId: A }, (tx) => tx.delete(security_events)),
  ).rejects.toMatchObject({ code: DENIED });
  // A failed sign-in with an unknown email belongs to no tenant.
  await auth.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
    tx.insert(security_events).values({
      id: testId(210),
      tenant_id: SYSTEM_TENANT_ID,
      kind: 'auth.sign_in_failed',
      outcome: 'failure',
    }),
  );
});

test('an error names the constraint, not what the user wrote', async () => {
  const error = await app
    .withTenant({ tenantId: A }, (tx) =>
      tx
        .insert(workspaces)
        .values(withNameNorm({ ...workspace, id: testId(202), tenant_id: A, name: 'مطعم' })),
    )
    .catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(DatabaseError);
  expect(error).toMatchObject({ code: '23505', constraint: 'workspaces_tenant_id_name_key' });
  expect(JSON.stringify([String(error), error, (error as Error).stack])).not.toContain('مطعم');
  expect((error as Error).cause).toBeUndefined();
});

test('PowerSync reads the rows of every tenant in the tables for devices, and no other table', async () => {
  const synced = syncedTables().map(({ name }) => name);
  const { rows: published } = await replication.query<{ name: string }>(
    `SELECT tablename AS name FROM pg_publication_tables WHERE pubname = 'powersync' ORDER BY 1`,
  );
  expect(published.map(({ name }) => name)).toEqual(synced);
  for (const name of Object.keys(TABLES)) {
    const all = () => replication.query(`SELECT FROM ${name}`);
    if (synced.includes(name)) {
      const { rowCount } = await owner.query(`SELECT FROM ${name}`);
      expect(rowCount).toBeGreaterThanOrEqual(2);
      await expect(all(), name).resolves.toMatchObject({ rowCount });
      await expect(replication.query(`DELETE FROM ${name}`), name).rejects.toMatchObject({
        code: DENIED,
      });
    } else {
      await expect(all(), name).rejects.toMatchObject({ code: DENIED });
    }
  }
});

test('policies can use the indexes', async () => {
  await app.withTenant({ tenantId: A }, async (tx) => {
    await tx.execute(sql`SET LOCAL enable_seqscan = off`);
    const { rows } = await tx.execute<{ 'QUERY PLAN': string }>(
      sql`EXPLAIN ${tx
        .select()
        .from(devices)
        .where(eq(devices.user_id, testId(100)))
        .getSQL()}`,
    );
    expect(rows.map((row) => row['QUERY PLAN']).join('\n')).toMatch(/Index Cond:.*tenant_id = /);
  });
});

test('a connection that dies during a transaction fails its query only', async () => {
  await expect(
    app.withTenant({ tenantId: A }, (tx) =>
      tx.execute(sql`SELECT pg_terminate_backend(pg_backend_pid())`),
    ),
  ).rejects.toBeInstanceOf(DatabaseError);
  expect(await app.withTenant({ tenantId: A }, (tx) => tx.$count(workspaces))).toBe(1);
});
