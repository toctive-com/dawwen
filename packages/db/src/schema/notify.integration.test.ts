// SPDX-License-Identifier: AGPL-3.0-only
// The constraints of reminders, notifications, their deliveries and scheduled runs (02-architecture §2.8, §7.2, E4 F4.3,
// T4.3-01). A device checks the same through DEVICE_ROWS (packages/core reminders.test.ts); row-level security is in
// rls.integration.test.ts.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import {
  devices,
  items,
  notification_deliveries,
  notifications,
  reminders,
  scheduled_runs,
  tenants,
  users,
  workspaces,
} from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
/** The user, workspace, item and phone of each tenant. */
const [USER_A, USER_B] = [testId(10), testId(11)] as const;
const [WORKSPACE_A, WORKSPACE_B] = [testId(20), testId(21)] as const;
const [ITEM_A, ITEM_B] = [testId(30), testId(31)] as const;
const [PHONE_A, PHONE_B] = [testId(40), testId(41)] as const;
const created_by = { kind: 'system' } as const;
const DAY_MS = 86_400_000;

let postgres: TestPostgres;
let client: pg.Client;
let db: NodePgDatabase;
let ops: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  db = drizzle(client);
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
  const tenantsOf = [
    [A, USER_A, WORKSPACE_A, ITEM_A, PHONE_A],
    [B, USER_B, WORKSPACE_B, ITEM_B, PHONE_B],
  ] as const;
  for (const [tenant_id, user_id, workspace_id, item_id, device_id] of tenantsOf) {
    await db.insert(tenants).values({ id: tenant_id, name: tenant_id });
    await db.insert(users).values({
      id: user_id,
      tenant_id,
      email: 'mona@example.com',
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role: 'owner',
    });
    await db.insert(devices).values({
      id: device_id,
      tenant_id,
      user_id,
      platform: 'ios',
      form_factor: 'phone',
      locale: 'ar',
    });
    await db.insert(workspaces).values({
      id: workspace_id,
      tenant_id,
      name: 'المحل',
      name_norm: 'المحل',
      kind: 'business',
      sort_key: 'a0',
      created_by,
    });
    await db.insert(items).values({
      id: item_id,
      tenant_id,
      workspace_id,
      type: 'task',
      status: 'todo',
      title: 'كلم المورد',
      sort_key: 'a0',
      created_by,
    });
  }
}, 120_000);
afterAll(async () => {
  await ops.close();
  await client.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Drizzle wraps the database's error, which names the violated constraint. */
const violates = async (query: PromiseLike<unknown>, constraint: string) => {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect((error as Error | undefined)?.cause, constraint).toMatchObject({ constraint });
};

let next = 100;
/** A fresh id for each row of the tests. */
const fresh = () => testId(next++);

const reminder = (): typeof reminders.$inferInsert => ({
  id: fresh(),
  tenant_id: A,
  item_id: ITEM_A,
  fire_at: new Date('2026-12-29T16:00:00Z'),
  rule: 'absolute',
});

const notification = (): typeof notifications.$inferInsert => {
  const id = fresh();
  return { id, tenant_id: A, user_id: USER_A, kind: 'reminder', dedupe_key: `reminder:${id}` };
};

test('[F4.3] a reminder has the offset and the prayer of its rule, and no other', async () => {
  const valid = [
    { rule: 'absolute', offset_min: null, anchor: null },
    { rule: 'relative_to_due', offset_min: 15, anchor: null },
    { rule: 'relative_to_due', offset_min: 0, anchor: null },
    // A day-precision item: at `brief_time` on the due day.
    { rule: 'relative_to_due', offset_min: null, anchor: null },
    { rule: 'prayer_anchor', offset_min: 10, anchor: 'maghrib' },
    { rule: 'prayer_anchor', offset_min: -15, anchor: 'fajr' },
  ] as const;
  for (const fields of valid) await db.insert(reminders).values({ ...reminder(), ...fields });
  const invalid = [
    { rule: 'absolute', offset_min: 15, anchor: null },
    { rule: 'absolute', offset_min: null, anchor: 'asr' },
    { rule: 'relative_to_due', offset_min: -5, anchor: null },
    { rule: 'relative_to_due', offset_min: 15, anchor: 'asr' },
    { rule: 'prayer_anchor', offset_min: null, anchor: 'asr' },
    { rule: 'prayer_anchor', offset_min: 10, anchor: null },
  ] as const;
  for (const fields of invalid) {
    await violates(
      db.insert(reminders).values({ ...reminder(), ...fields }),
      'reminders_rule_check',
    );
  }
});

test('[F4.3] a snoozed reminder knows until when, and channels are known ones', async () => {
  await violates(
    db.insert(reminders).values({ ...reminder(), status: 'snoozed' }),
    'reminders_snooze_check',
  );
  await db
    .insert(reminders)
    .values({ ...reminder(), status: 'snoozed', snoozed_until: new Date('2026-12-29T17:00:00Z') });
  await db.insert(reminders).values({ ...reminder(), channel_pref: ['push', 'local'] });
  await violates(
    db.insert(reminders).values({ ...reminder(), channel_pref: ['sms'] }),
    'reminders_channel_pref_check',
  );
});

test('a reminder belongs to an item of its tenant', async () => {
  await violates(
    db.insert(reminders).values({ ...reminder(), item_id: ITEM_B }),
    'reminders_item_fk',
  );
});

test('[§2.13] a reminder is finished when it fired or was cancelled, and waits again when it is set again', async () => {
  const past = new Date('2020-01-01T00:00:00Z');
  const row = { ...reminder(), updated_at: past };
  await db.insert(reminders).values(row);
  const finishedAt = async () =>
    (
      await db
        .select({ at: reminders.finished_at, updated: reminders.updated_at })
        .from(reminders)
        .where(eq(reminders.id, row.id))
    )[0];
  expect(await finishedAt()).toEqual({ at: null, updated: past });
  await db.update(reminders).set({ status: 'fired' }).where(eq(reminders.id, row.id));
  const fired = await finishedAt();
  expect(fired?.at?.getTime()).toBeGreaterThan(past.getTime());
  expect(fired?.at).toEqual(fired?.updated);
  // The sweep moving it out of the window is no change: it would otherwise stay 30 more days.
  await db.update(reminders).set({ in_window: false }).where(eq(reminders.id, row.id));
  expect(await finishedAt()).toEqual(fired);
  await db
    .update(reminders)
    .set({ status: 'scheduled', in_window: true })
    .where(eq(reminders.id, row.id));
  expect((await finishedAt())?.at).toBeNull();
  await db.update(reminders).set({ status: 'cancelled' }).where(eq(reminders.id, row.id));
  expect((await finishedAt())?.at).not.toBeNull();
  // A device cannot write it.
  await expect(
    db.execute(sql`UPDATE reminders SET finished_at = now() WHERE id = ${row.id}`),
  ).rejects.toThrow();
});

test('[§2.13] the sweep keeps waiting reminders and the last 30 days of finished ones and of notifications', async () => {
  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const cases = [
    // A reminder that waits stays, however old its time.
    { status: 'scheduled', updated_at: daysAgo(90), fire_at: daysAgo(60), kept: true },
    { status: 'snoozed', updated_at: daysAgo(40), fire_at: daysAgo(40), kept: true },
    { status: 'fired', updated_at: daysAgo(29), fire_at: daysAgo(29), kept: true },
    { status: 'fired', updated_at: daysAgo(31), fire_at: daysAgo(31), kept: false },
    // Cancelled before its time: what counts is when.
    { status: 'cancelled', updated_at: daysAgo(31), fire_at: daysAgo(-5), kept: false },
    { status: 'cancelled', updated_at: daysAgo(2), fire_at: daysAgo(60), kept: true },
  ] as const;
  const ids = cases.map(() => fresh());
  for (const [i, { kept, ...fields }] of cases.entries()) {
    await db.insert(reminders).values({
      ...reminder(),
      ...fields,
      id: ids[i] ?? '',
      tenant_id: B,
      item_id: ITEM_B,
      snoozed_until: fields.status === 'snoozed' ? now : null,
      in_window: !kept,
    });
  }
  const [recent, old] = [fresh(), fresh()];
  for (const [id, age] of [
    [recent, 29],
    [old, 31],
  ] as const) {
    await db.insert(notifications).values({
      ...notification(),
      id,
      tenant_id: B,
      user_id: USER_B,
      created_at: daysAgo(age),
    });
  }
  await sweepWindows(ops, { now });
  const flags = await db
    .select({ id: reminders.id, in_window: reminders.in_window })
    .from(reminders)
    .where(eq(reminders.tenant_id, B));
  for (const [i, { kept }] of cases.entries()) {
    expect(flags.find(({ id }) => id === ids[i])?.in_window, `case ${i}`).toBe(kept);
  }
  const notified = await db
    .select({ id: notifications.id, in_window: notifications.in_window })
    .from(notifications)
    .where(eq(notifications.tenant_id, B));
  expect(Object.fromEntries(notified.map(({ id, in_window }) => [id, in_window]))).toEqual({
    [recent]: true,
    [old]: false,
  });
});

test('[F4.3-AC2] one notification per dedupe key in a tenant', async () => {
  const first = notification();
  await db.insert(notifications).values(first);
  await violates(
    db.insert(notifications).values({ ...notification(), dedupe_key: first.dedupe_key }),
    'notifications_tenant_id_dedupe_key_key',
  );
  await db.insert(notifications).values({
    ...notification(),
    tenant_id: B,
    user_id: USER_B,
    dedupe_key: first.dedupe_key,
  });
});

test('[F4.3] a notification has a kind, a key, known channels, a priority of 1 to 4 and a read time when read', async () => {
  for (const kind of ['reminder', 'capture_result', 'morning_brief']) {
    await db.insert(notifications).values({ ...notification(), kind });
  }
  for (const kind of ['', 'Reminder', 'capture-result', '1kind']) {
    await violates(
      db.insert(notifications).values({ ...notification(), kind }),
      'notifications_kind_check',
    );
  }
  await violates(
    db.insert(notifications).values({ ...notification(), dedupe_key: '' }),
    'notifications_dedupe_key_check',
  );
  await violates(
    db.insert(notifications).values({ ...notification(), channels: ['push', 'pager'] }),
    'notifications_channels_check',
  );
  for (const priority of [0, 5]) {
    await violates(
      db.insert(notifications).values({ ...notification(), priority }),
      'notifications_priority_check',
    );
  }
  await violates(
    db.insert(notifications).values({ ...notification(), status: 'read' }),
    'notifications_read_check',
  );
  await db.insert(notifications).values({ ...notification(), status: 'read', read_at: new Date() });
  // A purged notification keeps its row without its text (§9.4.1).
  await db
    .insert(notifications)
    .values({ ...notification(), title: null, body: null, payload: null });
});

test('[F4.3-AC15] one delivery per notification, channel and device, also without a device', async () => {
  const { id } = notification();
  await db.insert(notifications).values({ ...notification(), id });
  const delivery = { tenant_id: A, notification_id: id, status: 'sent' } as const;
  await db
    .insert(notification_deliveries)
    .values({ ...delivery, id: fresh(), channel: 'push', device_id: PHONE_A });
  await violates(
    db
      .insert(notification_deliveries)
      .values({ ...delivery, id: fresh(), channel: 'push', device_id: PHONE_A }),
    'notification_deliveries_target_key',
  );
  await db.insert(notification_deliveries).values({ ...delivery, id: fresh(), channel: 'email' });
  await violates(
    db.insert(notification_deliveries).values({ ...delivery, id: fresh(), channel: 'email' }),
    'notification_deliveries_target_key',
  );
  await violates(
    db
      .insert(notification_deliveries)
      .values({ ...delivery, id: fresh(), channel: 'push', device_id: PHONE_B }),
    'notification_deliveries_device_fk',
  );
});

test('[§7.2] one scheduled run per user, kind and reminder', async () => {
  const run = { tenant_id: A, user_id: USER_A, kind: 'reminder' } as const;
  await violates(
    db.insert(scheduled_runs).values({ ...run, id: fresh() }),
    'scheduled_runs_rule_check',
  );
  const rule_id = fresh();
  await db
    .insert(scheduled_runs)
    .values({ ...run, id: fresh(), rule_id, next_run_at: new Date('2026-12-29T16:00:00Z') });
  await violates(
    db.insert(scheduled_runs).values({ ...run, id: fresh(), rule_id }),
    'scheduled_runs_rule_key',
  );
  await violates(
    db.insert(scheduled_runs).values({ ...run, id: fresh(), rule_id: fresh(), lock_version: -1 }),
    'scheduled_runs_lock_version_check',
  );
  await violates(
    db.insert(scheduled_runs).values({ ...run, id: fresh(), rule_id: fresh(), user_id: USER_B }),
    'scheduled_runs_user_fk',
  );
});
