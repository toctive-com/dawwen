// SPDX-License-Identifier: AGPL-3.0-only
// The security alert rule against Postgres, with the rights of the worker (T0.8-05, F0.8 AC 9 and AC 10).
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { createDatabase, type Database, migrate, schema } from '@dawwen/db';
import { createMemoryMailer, type MemoryMailer } from '@dawwen/notify';
import { createLogger } from '@dawwen/observability';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { createMemoryAlertPushes } from './delivery.js';
import { loadSecurityRules, type SecurityRules } from './rules.js';
import { SecurityAlerts } from './security-alerts.js';

const TENANT = '0190b000-0000-7000-8000-000000000001';
const OWNER = '0190b000-0000-7000-8000-000000000002';
const DEVICE = '0190b000-0000-7000-8000-000000000003';
const PROBE_TENANT = '0190b000-0000-7000-8000-000000000011';
const START = new Date('2026-12-24T08:00:00Z');
const MINUTE = 60_000;

const log = createLogger({ service: 'worker', level: 'silent' });
const links = {
  devices: 'https://app.example.com/settings/devices',
  runbooks: 'https://docs.example.com/',
};

let postgres: TestPostgres;
let rules: SecurityRules;
beforeAll(async () => {
  postgres = await startPostgres();
  rules = await loadSecurityRules();
}, 120_000);
afterAll(() => postgres.stop());

let owner: NodePgDatabase;
let app: Database;
let ops: Database;
let mailer: MemoryMailer;
let pushes: ReturnType<typeof createMemoryAlertPushes>;
let now: Date;
let closers: (() => Promise<unknown>)[] = [];

beforeEach(async () => {
  const database = await postgres.createDatabase();
  await migrate(database.ownerUrl);
  const pool = new pg.Pool({ connectionString: database.ownerUrl });
  owner = drizzle(pool);
  const options = { max: 2, onError: () => undefined };
  app = createDatabase(database.appUrl, options);
  ops = createDatabase(database.opsUrl, options);
  closers = [() => pool.end(), () => app.close(), () => ops.close()];
  mailer = createMemoryMailer();
  pushes = createMemoryAlertPushes();
  now = START;

  await owner.insert(schema.tenants).values([
    { id: TENANT, name: 'Example' },
    { id: PROBE_TENANT, name: 'Probe', synthetic: true },
  ]);
  await owner.insert(schema.users).values({
    id: OWNER,
    tenant_id: TENANT,
    email: 'owner@example.com',
    display_name: 'Owner',
    locale: 'en',
    timezone: 'Africa/Cairo',
    role: 'owner',
  });
  await owner.insert(schema.user_settings).values({
    id: '0190b000-0000-7000-8000-000000000004',
    tenant_id: TENANT,
    user_id: OWNER,
    locale: 'en',
    timezone: 'Africa/Cairo',
  });
  await owner.insert(schema.devices).values({
    id: DEVICE,
    tenant_id: TENANT,
    user_id: OWNER,
    platform: 'android',
    form_factor: 'phone',
    locale: 'en',
  });
});

afterEach(async () => {
  for (const close of closers) await close();
  closers = [];
});

let eventNumber = 0;
const event = (
  tenantId: string,
  kind: (typeof schema.security_events.$inferInsert)['kind'],
  minutes: number,
  extra = {},
) =>
  owner.insert(schema.security_events).values({
    id: `0190c000-0000-7000-8000-${String(++eventNumber).padStart(12, '0')}`,
    tenant_id: tenantId,
    kind,
    outcome: 'failure',
    at: new Date(START.getTime() + minutes * MINUTE),
    ...extra,
  });

const job = (operatorEmail?: string) =>
  new SecurityAlerts({} as PgBoss, app, ops, {
    rules,
    mailer,
    pushes,
    operator: operatorEmail ? { email: operatorEmail, locale: 'en' } : undefined,
    links,
    clock: () => now,
    log,
  });

const alertsOf = (tenantId: string) =>
  owner.select().from(schema.security_alerts).where(eq(schema.security_alerts.tenant_id, tenantId));

test('[F0.8-AC10] a token reuse emails and pushes the owner once, then dedupes for an hour', async () => {
  await event(TENANT, 'auth.refresh_reuse_revoked', 0.5, {
    device_id: DEVICE,
    ip_hash: Buffer.from('c0ffee00', 'hex'),
  });
  now = new Date(START.getTime() + MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 1, failed: 0 });

  expect(mailer.sent).toHaveLength(1);
  const [mail] = mailer.sent;
  expect(mail).toMatchObject({ to: 'owner@example.com', subject: 'An old sign-in token was used' });
  expect(mail?.text).toContain('Device: 0190b000');
  expect(mail?.text).toContain('Network: c0ffee00');
  expect(mail?.text).toContain('https://docs.example.com/docs/ops/security-alerts.md#token-reuse');
  expect(mail?.idempotencyKey).toMatch(/^security-alert\//);
  expect(pushes.sent).toEqual([
    {
      tenantId: TENANT,
      to: { userIds: [OWNER] },
      alerts: [expect.objectContaining({ kind: 'auth.refresh_reuse_revoked' })],
    },
  ]);
  const [alert] = await alertsOf(TENANT);
  expect(alert).toMatchObject({
    rule: 'token-reuse',
    device_id: DEVICE,
    events: 1,
    repeats: 0,
    email: 'sent',
    push: 'sent',
  });

  // The same device again within the hour: a repeat, no new message.
  await event(TENANT, 'auth.refresh_reuse_revoked', 20, { device_id: DEVICE });
  now = new Date(START.getTime() + 21 * MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 0, repeats: 1 });
  expect(mailer.sent).toHaveLength(1);
  expect(await alertsOf(TENANT)).toEqual([expect.objectContaining({ repeats: 1 })]);

  // A run that finds nothing new changes nothing: the cursor moved past the events.
  now = new Date(START.getTime() + 22 * MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 0, repeats: 0 });

  // After the hour it fires again.
  await event(TENANT, 'auth.refresh_reuse_revoked', 70, { device_id: DEVICE });
  now = new Date(START.getTime() + 71 * MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 1 });
  expect(mailer.sent).toHaveLength(2);
}, 60_000);

test('[F0.8-AC10] failures below the threshold stay silent; at the threshold one alert goes out', async () => {
  for (const minute of [1, 2, 3, 4]) await event(TENANT, 'auth.sign_in_failed', minute);
  now = new Date(START.getTime() + 5 * MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 0 });
  await event(TENANT, 'auth.sign_in_failed', 5.5);
  now = new Date(START.getTime() + 6 * MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 1 });
  expect(await alertsOf(TENANT)).toEqual([
    expect.objectContaining({ rule: 'sign-in-failures', device_id: null, events: 5 }),
  ]);
}, 60_000);

test('[F0.8-AC9] the system tenant and synthetic tenants alert the operator', async () => {
  for (let index = 0; index < 20; index++)
    await event(SYSTEM_TENANT_ID, 'auth.magic_link_verify_failed', index * 0.5);
  await event(PROBE_TENANT, 'device.probe_credential_rejected', 9, {
    detail: { reason: 'route', route: '/v1/items' },
  });
  now = new Date(START.getTime() + 10 * MINUTE);
  await expect(job('operator@example.com').run()).resolves.toMatchObject({ fired: 2 });
  expect(mailer.sent.map(({ to, subject }) => [to, subject]).toSorted()).toEqual([
    ['operator@example.com', 'Many failed sign-ins'],
    ['operator@example.com', 'The probe credential was refused'],
  ]);
  expect(pushes.sent.map(({ to }) => to)).toEqual(['operator', 'operator']);
}, 60_000);

test('[F0.8-AC9] without an operator address the alert is kept and says so', async () => {
  await event(PROBE_TENANT, 'device.probe_credential_rejected', 0.5, {
    detail: { reason: 'expired' },
  });
  now = new Date(START.getTime() + MINUTE);
  await job().run();
  expect(mailer.sent).toEqual([]);
  expect(await alertsOf(PROBE_TENANT)).toEqual([
    expect.objectContaining({ email: 'no_recipient', push: 'sent' }),
  ]);
}, 60_000);

test('[F0.8-AC9] a mail the provider refuses is recorded as failed, and the next tenant still runs', async () => {
  mailer.fail = true;
  await event(TENANT, 'auth.passkey_registered', 0.5, { device_id: DEVICE });
  now = new Date(START.getTime() + MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 1, failed: 1 });
  expect(await alertsOf(TENANT)).toEqual([
    expect.objectContaining({ email: 'failed', push: 'sent' }),
  ]);
}, 60_000);

test('[F0.8-AC9] past the hourly limit the rest share one email', async () => {
  const limited = { ...rules, emailPerHour: 2 };
  const kinds = [
    'auth.passkey_registered',
    'auth.oauth_linked',
    'auth.email_changed',
    'email.inbox_created',
  ] as const;
  for (const kind of kinds) await event(TENANT, kind, 0.5, { device_id: DEVICE });
  now = new Date(START.getTime() + MINUTE);
  await new SecurityAlerts({} as PgBoss, app, ops, {
    rules: limited,
    mailer,
    pushes,
    links,
    clock: () => now,
    log,
  }).run();
  expect(mailer.sent.map(({ subject }) => subject)).toEqual([
    'New access to this account',
    '3 more security alerts',
  ]);
  expect((await alertsOf(TENANT)).map(({ email }) => email).toSorted()).toEqual([
    'collapsed',
    'collapsed',
    'sent',
    'sent',
  ]);
  expect(pushes.sent).toHaveLength(1);
}, 60_000);
