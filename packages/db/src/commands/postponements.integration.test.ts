// SPDX-License-Identifier: AGPL-3.0-only
// The server's caches of F5.4 (T5.3-01): `items.postponed_count` and `last_postponed_at` follow the live rows of
// `item_postponements`, which only commands write and only the undo tombstones.
import { createReminder, postponeItem, removePostponement } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { item_postponements, items, reminders, tenants, users } from '../schema/index.js';
import { createRepo } from './repo.js';
import { type CommandOrigin, runCommand } from './run.js';

const session = { tenantId: testId(1), userId: testId(11) };
const origin: CommandOrigin = {
  source: 'ui',
  actor: { kind: 'user', user_id: session.userId, device_id: testId(31) },
};
const [workspace, item] = [testId(51), testId(52)];

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let next = 1000;
const newId = () => testId(next++);

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [session.tenantId]);
  const all = drizzle(owner);
  await all.insert(tenants).values({ id: session.tenantId, name: 'x' });
  await all.insert(users).values({
    id: session.userId,
    tenant_id: session.tenantId,
    locale: 'ar',
    timezone: 'Africa/Cairo',
    email: 'a@example.com',
    display_name: 'x',
    role: 'owner',
  });
  db = createDatabase(appUrl, { max: 2, onError: () => undefined });
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, origin.actor);
    await repo.insert('workspaces', {
      id: workspace,
      name: 'الشغل',
      kind: 'business',
      sort_key: 'a0',
    });
    await repo.insert('items', {
      id: item,
      workspace_id: workspace,
      type: 'task',
      status: 'todo',
      title: 'ابعت عرض السعر',
      sort_key: 'a0',
      due_date: '2027-01-14',
      due_precision: 'day',
    });
  });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const at = (moment: string) => new Date(moment);
const postpone = (to_date: string, postponement_id: string, now: Date) =>
  db.withTenant(session, (tx) =>
    runCommand(
      tx,
      postponeItem,
      {
        id: item,
        to_date,
        source: 'ui',
        postponement_id,
        zone: 'Africa/Cairo',
        from_date: '2027-01-14',
      },
      { session, origin, now, newId },
    ),
  );
const cache = () =>
  db.withTenant(session, async (tx) => {
    const [row] = await tx
      .select({ count: items.postponed_count, last: items.last_postponed_at })
      .from(items)
      .where(eq(items.id, item));
    return row;
  });

test('[F4.5-AC10] the server counts the live rows, and the undo of a postpone takes its row out of the count', async () => {
  const [first, second] = [newId(), newId()];
  // Two devices postpone the item from the same day: two rows, a count of 2 (F5.4-AC9).
  await postpone('2027-01-17', first, at('2027-01-14T10:00:00.000Z'));
  expect(await cache()).toEqual({ count: 1, last: at('2027-01-14T10:00:00.000Z') });
  await postpone('2027-01-17', second, at('2027-01-14T11:00:00.000Z'));
  expect(await cache()).toEqual({ count: 2, last: at('2027-01-14T11:00:00.000Z') });

  await db.withTenant(session, (tx) =>
    runCommand(
      tx,
      removePostponement,
      { id: second },
      {
        session,
        origin,
        now: at('2027-01-14T12:00:00.000Z'),
        newId,
      },
    ),
  );
  expect(await cache()).toEqual({ count: 1, last: at('2027-01-14T10:00:00.000Z') });
  // Set once: a second remove from another device changes nothing, and writes no history.
  const again = await db.withTenant(session, (tx) =>
    runCommand(
      tx,
      removePostponement,
      { id: second },
      {
        session,
        origin,
        now: at('2027-01-14T13:00:00.000Z'),
        newId,
      },
    ),
  );
  expect(again).toBeUndefined();
  const { rows } = await owner.query<{ deleted_at: Date }>(
    'SELECT deleted_at FROM item_postponements WHERE id = $1',
    [second],
  );
  expect(rows).toEqual([{ deleted_at: at('2027-01-14T12:00:00.000Z') }]);

  await db.withTenant(session, (tx) =>
    runCommand(
      tx,
      removePostponement,
      { id: first },
      {
        session,
        origin,
        now: at('2027-01-14T14:00:00.000Z'),
        newId,
      },
    ),
  );
  expect(await cache()).toEqual({ count: 0, last: null });
});

test('the application may set the tombstone of a postponement, but never delete one', async () => {
  const { rows } = await owner.query<{ update: boolean; delete: boolean }>(
    `SELECT has_table_privilege('dawwen_app', 'item_postponements', 'UPDATE') AS update,
            has_table_privilege('dawwen_app', 'item_postponements', 'DELETE') AS delete`,
  );
  expect(rows).toEqual([{ update: true, delete: false }]);
  const live = await db.withTenant(session, (tx) =>
    tx.select({ n: sql<number>`count(*)::int` }).from(item_postponements),
  );
  expect(live).toEqual([{ n: 2 }]);
});

test('[§3.4-7] the database keeps a postponement as it was inserted: only one tombstone and the sync window change', async () => {
  const id = newId();
  await postpone('2027-01-17', id, at('2027-01-15T10:00:00.000Z'));
  const update = (values: Partial<typeof item_postponements.$inferInsert>) =>
    db.withTenant(session, (tx) =>
      tx.update(item_postponements).set(values).where(eq(item_postponements.id, id)),
    );
  for (const values of [
    { to_date: '2027-01-20' },
    { from_date: '2027-01-10' },
    { source: 'agent' as const },
    { at: at('2027-01-01T00:00:00.000Z') },
    { item_id: newId() },
  ]) {
    await expect(update(values), Object.keys(values).join()).rejects.toThrow();
  }
  // The server moves the sync window; the tombstone is set once, and never cleared or moved.
  await update({ in_window: false });
  await update({ deleted_at: at('2027-01-15T11:00:00.000Z') });
  await expect(update({ deleted_at: null })).rejects.toThrow();
  await expect(update({ deleted_at: at('2027-01-15T12:00:00.000Z') })).rejects.toThrow();
  const { rows } = await owner.query<{ deleted_at: Date; to_date: string; in_window: boolean }>(
    'SELECT deleted_at, to_date::text, in_window FROM item_postponements WHERE id = $1',
    [id],
  );
  expect(rows).toEqual([
    { deleted_at: at('2027-01-15T11:00:00.000Z'), to_date: '2027-01-17', in_window: false },
  ]);
});

test('[F4.3] a postponed item takes its reminders along: a reminder relative to its due gets a new fire_at', async () => {
  const task = newId();
  const reminder = newId();
  const now = at('2027-02-01T09:00:00.000Z');
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, session.tenantId, origin.actor);
    await repo.insert('items', {
      id: task,
      workspace_id: workspace,
      type: 'task',
      status: 'todo',
      title: 'ادفع الإيجار',
      sort_key: 'a1',
      due_at: '2027-02-10T13:00:00.000Z',
      due_precision: 'exact',
    });
    await runCommand(
      tx,
      createReminder,
      { id: reminder, item_id: task, rule: 'relative_to_due', offset_min: 30 },
      { session, origin, now, newId },
    );
  });
  const fireAt = async () =>
    db.withTenant(session, async (tx) => {
      const [row] = await tx
        .select({ fire_at: reminders.fire_at, status: reminders.status })
        .from(reminders)
        .where(eq(reminders.id, reminder));
      return row;
    });
  expect(await fireAt()).toEqual({ fire_at: at('2027-02-10T12:30:00.000Z'), status: 'scheduled' });
  const group = await db.withTenant(session, (tx) =>
    runCommand(
      tx,
      postponeItem,
      {
        id: task,
        to_date: '2027-02-12',
        source: 'ui',
        postponement_id: newId(),
        zone: 'Africa/Cairo',
      },
      { session, origin, now, newId },
    ),
  );
  // Same clock time on the new day, and the reminder half an hour before it, in the same action group.
  expect(await fireAt()).toEqual({ fire_at: at('2027-02-12T12:30:00.000Z'), status: 'scheduled' });
  const { rows } = await owner.query<{ entity_type: string }>(
    'SELECT entity_type FROM action_log WHERE group_id = $1 ORDER BY seq',
    [group],
  );
  expect(rows.map(({ entity_type }) => entity_type)).toEqual([
    'items',
    'reminders',
    'item_postponements',
  ]);
});
