// SPDX-License-Identifier: AGPL-3.0-only
import {
  type AnyCommand,
  defineCommand,
  dismissNotification,
  readNotifications,
  updateSettings,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';
import { createDatabase, type Database, DatabaseError, type Transaction } from '../database.js';
import { migrate } from '../migrate.js';
import {
  action_groups,
  action_log,
  notifications,
  tenants,
  user_settings,
  users,
  workspaces,
} from '../schema/index.js';
import { createRepo } from './repo.js';
import { type CommandOrigin, runCommand, runCommands } from './run.js';

const [A, B] = [testId(1), testId(2)];
const session = { tenantId: A, userId: testId(11) };
const other = { tenantId: B, userId: testId(12) };
const settingsOf = { [A]: testId(21), [B]: testId(22) };
const origin: CommandOrigin = {
  source: 'ui',
  actor: { kind: 'user', user_id: session.userId, device_id: testId(31) },
  ref: { command_id: testId(41) },
};
const now = new Date('2026-12-19T10:00:00.123Z');

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let count = 1000;
const newId = () => testId(count++);

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const { tenantId, userId } of [session, other]) {
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    const all = drizzle(owner);
    await all.insert(tenants).values({ id: tenantId, name: 'x' });
    const common = { tenant_id: tenantId, locale: 'ar', timezone: 'Africa/Cairo' } as const;
    await all.insert(users).values({
      ...common,
      id: userId,
      email: 'a@example.com',
      display_name: 'x',
      role: 'owner',
    });
    await all
      .insert(user_settings)
      .values({ ...common, id: settingsOf[tenantId] ?? '', user_id: userId });
  }
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const run = (tx: Transaction, command: AnyCommand, args: unknown, scope = session) =>
  runCommand(tx, command, args, { session: scope, origin, now, newId });

const addWorkspace = defineCommand({
  name: 'test.addWorkspace',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ id: z.string(), name: z.string() }),
  touches: {
    workspaces: ['name', 'kind', 'sort_key', 'vocabulary', 'work_days', 'archived_at'],
  },
  run: ({ insert, now }, { id, name }) =>
    insert('workspaces', {
      id,
      name,
      kind: 'business',
      sort_key: 'a0',
      vocabulary: [{ term: 'مورد', variants: ['supplier'], kind: 'jargon' }],
      work_days: [0, 6],
      archived_at: now,
    }),
}) as AnyCommand;

test('a command changes the data and writes its history', async () => {
  const args = { group: 'general', patch: { locale: 'en', theme: 'system' } };
  const group = await db.withTenant(session, (tx) => run(tx, updateSettings, args));
  await db.withTenant(session, async (tx) => {
    expect(await tx.select({ locale: user_settings.locale }).from(user_settings)).toEqual([
      { locale: 'en' },
    ]);
    const groups = await tx
      .select()
      .from(action_groups)
      .where(eq(action_groups.id, group ?? ''));
    expect(groups).toMatchObject([
      {
        user_id: session.userId,
        source: 'ui',
        actor: origin.actor,
        source_ref: origin.ref,
        created_at: now,
        reversible: true,
        undone_at: null,
      },
    ]);
    const log = await tx
      .select()
      .from(action_log)
      .where(eq(action_log.group_id, group ?? ''));
    expect(log).toMatchObject([
      {
        seq: 1,
        command: 'settings.update',
        entity_type: 'user_settings',
        entity_id: settingsOf[A],
        before: { locale: 'ar' },
        after: { locale: 'en' },
      },
    ]);
    expect(await run(tx, updateSettings, args)).toBeUndefined();
  });
  const { rows } = await owner.query<{ locale: string }>(
    'SELECT locale FROM user_settings ORDER BY id',
  );
  expect(rows.map(({ locale }) => locale)).toEqual(['en', 'ar']);
});

test('several commands are one thing that happened: one group, their changes in order', async () => {
  const [first, second] = [testId(57), testId(58)];
  const { groupId, changes } = await db.withTenant(session, (tx) =>
    runCommands(
      tx,
      [
        { command: addWorkspace, args: { id: first, name: 'Five' } },
        { command: updateSettings, args: { group: 'general', patch: { theme: 'dark' } } },
        // Nothing to change: it adds no row to the group.
        { command: updateSettings, args: { group: 'general', patch: { theme: 'dark' } } },
        { command: addWorkspace, args: { id: second, name: 'Six' } },
      ],
      { session, origin: { ...origin, ref: { tool_call_id: testId(59) } }, now, newId },
    ),
  );
  expect(changes.map(({ entity_id }) => entity_id)).toEqual([first, settingsOf[A], second]);
  await db.withTenant(session, async (tx) => {
    const log = await tx
      .select({ seq: action_log.seq, command: action_log.command, id: action_log.entity_id })
      .from(action_log)
      .where(eq(action_log.group_id, groupId ?? ''))
      .orderBy(asc(action_log.seq));
    expect(log).toEqual([
      { seq: 1, command: 'test.addWorkspace', id: first },
      { seq: 2, command: 'settings.update', id: settingsOf[A] },
      { seq: 3, command: 'test.addWorkspace', id: second },
    ]);
    // Nothing changed: no empty group.
    expect(
      await runCommands(
        tx,
        [{ command: updateSettings, args: { group: 'general', patch: { theme: 'dark' } } }],
        { session, origin, now, newId },
      ),
    ).toEqual({ changes: [], groupId: undefined, reconciled: false });
  });
});

test('a refused insert does not end the transaction', async () => {
  await db.withTenant(session, async (tx) => {
    const [first, second] = [testId(52), testId(53)];
    await run(tx, addWorkspace, { id: first, name: 'Two' });
    await expect(run(tx, addWorkspace, { id: first, name: 'Three' })).rejects.toMatchObject({
      code: 'E_ALREADY_EXISTS',
    });
    await expect(run(tx, addWorkspace, { id: second, name: 'TWO' })).rejects.toMatchObject({
      code: 'E_CONFLICT_NATURAL_KEY',
    });
    expect(await run(tx, addWorkspace, { id: second, name: 'Three' })).toBeDefined();
  });
});

test('a failed command leaves neither data nor history', async () => {
  const half: AnyCommand = {
    ...addWorkspace,
    run: async (...input) => {
      await addWorkspace.run(...input);
      throw new Error('stop');
    },
  };
  const id = testId(54);
  await expect(db.withTenant(session, (tx) => run(tx, half, { id, name: 'Half' }))).rejects.toThrow(
    'stop',
  );
  await db.withTenant(session, async (tx) => {
    expect(await tx.select().from(workspaces).where(eq(workspaces.id, id))).toEqual([]);
    expect(await tx.select().from(action_log).where(eq(action_log.entity_id, id))).toEqual([]);
  });
});

test('a failed query in a savepoint does not show its values', async () => {
  const bad: AnyCommand = {
    ...addWorkspace,
    run: ({ insert }, args: { id: string; name: string }) =>
      insert('workspaces', { ...args, kind: 'wrong' }),
  };
  await db.withTenant(session, async (tx) => {
    const error = await tx
      .transaction((savepoint) => run(savepoint, bad, { id: testId(56), name: 'كلّم منى' }))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(String(error)).toBe('DatabaseError: Query failed: 22P02');
    // The savepoint is rolled back, so the next command of the batch can run.
    expect(await run(tx, addWorkspace, { id: testId(56), name: 'Four' })).toBeDefined();
  });
});

test('a moment in another form is a mistake in the code', async () => {
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, A, origin.actor);
    for (const archived_at of ['2026-12-19T12:00:00+02:00', 'soon', 5]) {
      await expect(repo.update('workspaces', testId(51), { archived_at })).rejects.toThrow(
        'archived_at is not a moment in UTC',
      );
    }
  });
});

test('nobody can give the history to another user', async () => {
  for (const table of ['action_groups', 'action_log']) {
    await expect(
      owner.query(`UPDATE ${table} SET user_id = $1`, [other.userId]),
    ).rejects.toMatchObject({ code: '23000' });
  }
});

test('a command cannot reach another tenant', async () => {
  await db.withTenant(session, async (tx) => {
    const repo = createRepo(tx, A, origin.actor);
    expect(await repo.get('user_settings', settingsOf[B] ?? '')).toBeUndefined();
    expect(await repo.find('user_settings', { user_id: other.userId })).toEqual([]);
  });
  await expect(
    db.withTenant(session, (tx) => run(tx, addWorkspace, { id: testId(55), name: 'x' }, other)),
  ).rejects.toThrow('42501');
});

test("[F4.3] another user's notification is not found, also in the same tenant, and nothing changes", async () => {
  // A second user of tenant A, with a notification of each.
  const colleague = { tenantId: A, userId: testId(13) };
  const [mine, theirs] = [testId(61), testId(62)];
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [A]);
  const all = drizzle(owner);
  await all.insert(users).values({
    id: colleague.userId,
    tenant_id: A,
    locale: 'ar',
    timezone: 'Africa/Cairo',
    email: 'b@example.com',
    display_name: 'y',
    role: 'member',
  });
  for (const [id, user_id] of [
    [mine, session.userId],
    [theirs, colleague.userId],
  ] as const) {
    await all.insert(notifications).values({
      id,
      tenant_id: A,
      user_id,
      kind: 'reminder',
      title: 'x',
      dedupe_key: `reminder:${id}`,
      status: 'sent',
    });
  }
  const states = () =>
    db.withTenant(session, (tx) =>
      tx
        .select({
          id: notifications.id,
          status: notifications.status,
          read_at: notifications.read_at,
        })
        .from(notifications)
        .orderBy(asc(notifications.id)),
    );
  const before = await states();
  for (const [command, args] of [
    [readNotifications, { ids: [mine, theirs] }],
    [dismissNotification, { id: theirs }],
  ] as const) {
    await expect(db.withTenant(session, (tx) => run(tx, command, args))).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
  }
  expect(await states()).toEqual(before);
  // The colleague reads their own.
  await db.withTenant(colleague, (tx) => run(tx, readNotifications, { ids: [theirs] }, colleague));
  expect((await states()).find(({ id }) => id === theirs)).toMatchObject({
    status: 'read',
    read_at: now,
  });
});

test('parallel edits of one row both survive, and their history is in order', async () => {
  // A zone change moves the nudge runs: it sends `nudge.materialize`, which goes nowhere here.
  const jobs = { send: () => Promise.resolve() };
  const edit = (patch: object) =>
    db.withTenant(session, (tx) =>
      runCommand(
        tx,
        updateSettings,
        { group: 'general', patch },
        { session, origin, now, newId, jobs },
      ),
    );
  const groups = await Promise.all(
    ['Asia/Dubai', 'Asia/Riyadh', 'Europe/Paris'].map((timezone) => edit({ timezone })),
  );
  await edit({ numerals: 'arab' });
  await db.withTenant(session, async (tx) => {
    const log = await tx.select().from(action_log).orderBy(asc(action_log.seq));
    const steps = log.filter((row) => groups.includes(row.group_id));
    const befores = steps.map((row) => row.before?.['timezone']);
    const afters = steps.map((row) => row.after['timezone']);
    const [final] = await tx.select().from(user_settings);
    // Each edit started from the result of another one, so nothing was overwritten unseen.
    expect([...befores, final?.timezone].sort()).toEqual(['Africa/Cairo', ...afters].sort());
    expect(final?.numerals).toBe('arab');
  });
});

test('the application cannot change or delete the history', async () => {
  for (const change of [
    (tx: Transaction) => tx.update(action_log).set({ command: 'x' }),
    (tx: Transaction) => tx.delete(action_log),
    (tx: Transaction) => tx.update(action_groups).set({ source: 'agent' }),
    (tx: Transaction) => tx.delete(action_groups),
  ]) {
    await expect(db.withTenant(session, async (tx) => void (await change(tx)))).rejects.toThrow(
      '42501',
    );
  }
});
