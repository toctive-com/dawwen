// SPDX-License-Identifier: AGPL-3.0-only
// The security alert rule against Postgres, with the rights of the worker (T0.8-05, F0.8 AC 9 and AC 10).
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { createDatabase, type Database, migrate, schema } from '@dawwen/db';
import { createMemoryMailer, type MemoryMailer } from '@dawwen/notify';
import { createLogger } from '@dawwen/observability';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { startPostgres, type TestPostgres, type TestTemplate } from '@dawwen/testing/postgres';
import { asc, eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { createMemoryAlertPushes } from './delivery.js';
import { loadSecurityRules, type SecurityRules } from './rules.js';
import {
  EVALUATION_LAG_MS,
  MAX_ATTEMPTS,
  retryDelayMs,
  SecurityAlerts,
} from './security-alerts.js';

const TENANT = '0190b000-0000-7000-8000-000000000001';
const OWNER = '0190b000-0000-7000-8000-000000000002';
const DEVICE = '0190b000-0000-7000-8000-000000000003';
const PROBE_TENANT = '0190b000-0000-7000-8000-000000000011';
const START = new Date('2026-12-24T08:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const log = createLogger({ service: 'worker', level: 'silent' });
const links = {
  devices: 'https://app.example.com/settings/account',
  runbooks: 'https://docs.example.com/',
};

let postgres: TestPostgres;
/** Migrated once, and copied for each test: a migration per test took most of a test's timeout on CI. */
let migrated: TestTemplate;
let rules: SecurityRules;
beforeAll(async () => {
  postgres = await startPostgres();
  migrated = await postgres.createTemplate(({ ownerUrl }) => migrate(ownerUrl));
  rules = await loadSecurityRules();
}, 120_000);
afterAll(() => postgres.stop(), CONTAINER_STOP_MS);

let owner: NodePgDatabase;
let app: Database;
let ops: Database;
let mailer: MemoryMailer;
let pushes: ReturnType<typeof createMemoryAlertPushes>;
let now: Date;
let closers: (() => Promise<unknown>)[] = [];

beforeEach(async () => {
  const database = await migrated.createDatabase();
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

/** A run whose evaluated span ends `minutes` after START: the clock is the lag later. */
const tick = (minutes: number) => new Date(START.getTime() + minutes * MINUTE + EVALUATION_LAG_MS);
const later = (ms: number) => {
  now = new Date(now.getTime() + ms);
};

const messagesOf = (tenantId: string) =>
  owner
    .select()
    .from(schema.security_alert_messages)
    .where(eq(schema.security_alert_messages.tenant_id, tenantId))
    .orderBy(asc(schema.security_alert_messages.created_at));

const alertsOf = (tenantId: string) =>
  owner.select().from(schema.security_alerts).where(eq(schema.security_alerts.tenant_id, tenantId));

test('[F0.8-AC10] a token reuse emails and pushes the owner once, then dedupes for an hour', async () => {
  await event(TENANT, 'auth.refresh_reuse_revoked', 0.5, {
    device_id: DEVICE,
    ip_hash: Buffer.from('c0ffee00', 'hex'),
  });
  now = tick(1);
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
  now = tick(21);
  await expect(job().run()).resolves.toMatchObject({ fired: 0, repeats: 1 });
  expect(mailer.sent).toHaveLength(1);
  expect(await alertsOf(TENANT)).toEqual([expect.objectContaining({ repeats: 1 })]);

  // A run that finds nothing new changes nothing: the cursor moved past the events.
  now = tick(22);
  await expect(job().run()).resolves.toMatchObject({ fired: 0, repeats: 0 });

  // After the hour it fires again.
  await event(TENANT, 'auth.refresh_reuse_revoked', 70, { device_id: DEVICE });
  now = tick(71);
  await expect(job().run()).resolves.toMatchObject({ fired: 1 });
  expect(mailer.sent).toHaveLength(2);
}, 60_000);

test('[F0.8-AC10] failures below the threshold stay silent; at the threshold one alert goes out', async () => {
  for (const minute of [1, 2, 3, 4]) await event(TENANT, 'auth.sign_in_failed', minute);
  now = tick(5);
  await expect(job().run()).resolves.toMatchObject({ fired: 0 });
  await event(TENANT, 'auth.sign_in_failed', 5.5);
  now = tick(6);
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
  now = tick(10);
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
  now = tick(1);
  await job().run();
  expect(mailer.sent).toEqual([]);
  expect(await alertsOf(PROBE_TENANT)).toEqual([
    expect.objectContaining({ email: 'no_recipient', push: 'sent' }),
  ]);
}, 60_000);

test('[F0.8-AC9] a mail the provider refuses is recorded as failed, and the next tenant still runs', async () => {
  mailer.fail = true;
  await event(TENANT, 'auth.passkey_registered', 0.5, { device_id: DEVICE });
  now = tick(1);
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
  now = tick(1);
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

test('[F0.8-AC10] an event whose transaction commits after its moment is still decided, once', async () => {
  now = tick(10);
  await expect(job().run()).resolves.toMatchObject({ fired: 0 });
  // The API stamped the event 200 ms before the clock of that run, and its transaction committed after the run. A
  // cursor at the clock would have passed it for good; the lagged span reaches it two runs later.
  await event(TENANT, 'auth.passkey_registered', (now.getTime() - 200 - START.getTime()) / MINUTE, {
    device_id: DEVICE,
  });
  later(MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 0 });
  later(MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 1 });
  later(MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 0, repeats: 0 });
  expect(mailer.sent).toHaveLength(1);
  expect(await alertsOf(TENANT)).toEqual([expect.objectContaining({ rule: 'grants', repeats: 0 })]);
}, 60_000);

test('[F0.8-AC9] a refused mail is tried again with the same key after its backoff, then marked sent', async () => {
  mailer.fail = true;
  await event(TENANT, 'auth.passkey_registered', 0.5, { device_id: DEVICE });
  now = tick(1);
  await expect(job().run()).resolves.toMatchObject({ fired: 1, sent: 1, failed: 1 });
  const [email] = (await messagesOf(TENANT)).filter(({ channel }) => channel === 'email');
  expect(email).toMatchObject({
    status: 'failed',
    attempts: 1,
    next_attempt_at: new Date(now.getTime() + retryDelayMs(1)),
  });
  expect(email?.payload).not.toBeNull();
  expect(await alertsOf(TENANT)).toEqual([
    expect.objectContaining({ email: 'failed', push: 'sent' }),
  ]);

  // Before the backoff: nothing is tried.
  mailer.fail = false;
  later(MINUTE);
  await expect(job().run()).resolves.toMatchObject({ sent: 0, failed: 0 });
  expect(mailer.sent).toEqual([]);

  later(retryDelayMs(1) - MINUTE);
  await expect(job().run()).resolves.toMatchObject({ fired: 0, sent: 1, failed: 0 });
  expect(mailer.sent).toEqual([
    expect.objectContaining({ idempotencyKey: `security-alert/${email?.id ?? ''}` }),
  ]);
  expect(await messagesOf(TENANT)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        channel: 'email',
        status: 'sent',
        attempts: 2,
        payload: null,
        next_attempt_at: null,
      }),
      expect.objectContaining({ channel: 'push', status: 'sent', attempts: 1, payload: null }),
    ]),
  );
  expect(await alertsOf(TENANT)).toEqual([
    expect.objectContaining({ email: 'sent', push: 'sent' }),
  ]);
}, 60_000);

test('[F0.8-AC9] a worker that stops between the commit and the send loses no message', async () => {
  await event(TENANT, 'auth.passkey_registered', 0.5, { device_id: DEVICE });
  now = tick(1);
  const stopped = job();
  Object.assign(stopped, { deliver: () => Promise.reject(new Error('The worker stopped')) });
  await expect(stopped.run()).resolves.toMatchObject({ fired: 1, sent: 0 });
  expect(mailer.sent).toEqual([]);
  expect(await alertsOf(TENANT)).toEqual([
    expect.objectContaining({ email: 'pending', push: 'pending' }),
  ]);

  later(retryDelayMs(1));
  await expect(job().run()).resolves.toMatchObject({ fired: 0, sent: 2 });
  expect(mailer.sent).toHaveLength(1);
  expect(pushes.sent).toHaveLength(1);
  expect(await alertsOf(TENANT)).toEqual([
    expect.objectContaining({ email: 'sent', push: 'sent' }),
  ]);
}, 60_000);

test('[F0.8-AC9] retries stop at the attempt cap, empty the message and never count twice against the hourly limit', async () => {
  const oneAnHour = { ...rules, emailPerHour: 1 };
  const limitedJob = () =>
    new SecurityAlerts({} as PgBoss, app, ops, {
      rules: oneAnHour,
      mailer,
      pushes,
      links,
      clock: () => now,
      log,
    });
  mailer.fail = true;
  await event(TENANT, 'auth.passkey_registered', 0.5, { device_id: DEVICE });
  now = tick(1);
  await limitedJob().run();
  // A second alert within the hour: the failing message already used the hour's one email.
  await event(TENANT, 'auth.oauth_linked', 2, { device_id: DEVICE });
  later(2 * MINUTE);
  await expect(limitedJob().run()).resolves.toMatchObject({ fired: 1 });
  expect((await alertsOf(TENANT)).map(({ email }) => email).toSorted()).toEqual([
    'failed',
    'rate_limited',
  ]);

  for (let attempts = 1; attempts < MAX_ATTEMPTS; attempts++) {
    later(retryDelayMs(attempts));
    await limitedJob().run();
  }
  const emails = (await messagesOf(TENANT)).filter(({ channel }) => channel === 'email');
  expect(emails).toEqual([
    expect.objectContaining({
      status: 'failed',
      attempts: MAX_ATTEMPTS,
      next_attempt_at: null,
      payload: null,
    }),
  ]);
  mailer.fail = false;
  later(HOUR);
  await limitedJob().run();
  expect(mailer.sent).toEqual([]);
}, 60_000);

test('[F0.8-AC9] a message that is still failing after 24 hours is given up and emptied', async () => {
  mailer.fail = true;
  await event(TENANT, 'auth.passkey_registered', 0.5, { device_id: DEVICE });
  now = tick(1);
  await job().run();
  mailer.fail = false;
  later(24 * HOUR);
  await expect(job().run()).resolves.toMatchObject({ sent: 0 });
  expect(mailer.sent).toEqual([]);
  expect((await messagesOf(TENANT)).find(({ channel }) => channel === 'email')).toMatchObject({
    status: 'failed',
    next_attempt_at: null,
    payload: null,
  });
}, 60_000);
