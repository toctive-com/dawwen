// SPDX-License-Identifier: AGPL-3.0-only
// The table of the running timer (02-architecture §2.7, §2.13, E5 F5.7, E6 F6.5, T5.7-01, migration 0039): its
// constraints, the one-open-session backstop, its window and its tenant policy. A device checks the same constraints
// through DEVICE_ROWS (packages/core focus/row.test.ts); the generic row-level security of every table is in
// rls.integration.test.ts.
import { FOCUS_NEXT_STEP_MAX } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { and, eq, ne } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { withNameNorm } from '../commands/repo.js';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import { devices, focus_sessions, items, tenants, users, workspaces } from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
/** Mona and Sara share tenant A; Hassan is the owner of tenant B. Each has a device, a workspace and an item. */
const [MONA, SARA, HASSAN] = [testId(10), testId(11), testId(12)] as const;
const DEVICES = new Map([
  [MONA, testId(20)],
  [SARA, testId(21)],
  [HASSAN, testId(22)],
]);
const WORKSPACES = new Map([
  [A, testId(30)],
  [B, testId(31)],
]);
const ITEMS = new Map([
  [A, testId(40)],
  [B, testId(41)],
]);
/** The id that a fixture map holds for a user or tenant. */
const of = (ids: ReadonlyMap<string, string>, key: string): string => {
  const found = ids.get(key);
  if (found === undefined) throw new Error(`No fixture for ${key}`);
  return found;
};
const DEVICE = (user: string) => of(DEVICES, user);
const WORKSPACE = (tenant: string) => of(WORKSPACES, tenant);
const ITEM = (tenant: string) => of(ITEMS, tenant);
const DAY_MS = 86_400_000;

let postgres: TestPostgres;
let ownerUrl: string;
let client: pg.Client;
let db: NodePgDatabase;
let app: Database;
let ops: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  ownerUrl = urls.ownerUrl;
  await migrate(ownerUrl);
  client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  db = drizzle(client);
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
  const created_by = { kind: 'system' } as const;
  for (const [tenant_id, people] of [
    [A, [MONA, SARA]],
    [B, [HASSAN]],
  ] as const) {
    await db.insert(tenants).values({ id: tenant_id, name: tenant_id });
    for (const id of people) {
      await db.insert(users).values({
        id,
        tenant_id,
        email: `${id}@example.com`,
        display_name: 'منى',
        locale: 'ar',
        timezone: 'Africa/Cairo',
        role: id === SARA ? 'member' : 'owner',
      });
      await db.insert(devices).values({
        id: DEVICE(id),
        tenant_id,
        user_id: id,
        platform: 'android',
        form_factor: 'phone',
        locale: 'ar',
      });
    }
    await db.insert(workspaces).values(
      withNameNorm({
        id: WORKSPACE(tenant_id),
        tenant_id,
        name: 'مطعم',
        kind: 'business',
        sort_key: 'a0',
        created_by,
      }),
    );
    await db.insert(items).values({
      id: ITEM(tenant_id),
      tenant_id,
      workspace_id: WORKSPACE(tenant_id),
      type: 'task',
      status: 'todo',
      title: 'حضّر العرض',
      sort_key: 'a0',
      created_by,
    });
  }
}, 120_000);
afterAll(async () => {
  await app.close();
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
  expect((error as Error | undefined)?.cause ?? error, constraint).toMatchObject({ constraint });
};

let next = 100;
const fresh = () => testId(next++);
const START = new Date('2026-12-29T09:00:00.000Z');
const minutes = (n: number) => new Date(START.getTime() + n * 60_000);

type Session = typeof focus_sessions.$inferInsert;
/** An ended focus session of Mona on the item of tenant A; tests open it or change it as they need. */
const session = (change: Partial<Session> = {}): Session => ({
  id: fresh(),
  tenant_id: A,
  user_id: MONA,
  item_id: ITEM(A),
  workspace_id: WORKSPACE(A),
  device_id: DEVICE(MONA),
  mode: 'focus',
  started_at: START,
  planned_end_at: minutes(50),
  ended_at: minutes(50),
  state: 'ended',
  outcome: 'done',
  ...change,
});
const open = (change: Partial<Session> = {}): Session =>
  session({ ended_at: null, state: 'active', outcome: null, ...change });

/** Ends every open session, so that each test starts with none open. */
const endAll = () =>
  db
    .update(focus_sessions)
    .set({ state: 'ended', ended_at: minutes(60), outcome: 'abandoned', paused_at: null })
    .where(ne(focus_sessions.state, 'ended'));

describe('[§2.7] one open session per user', () => {
  test('a second open session of the same user is refused, also a paused one or a timer', async () => {
    await endAll();
    await db.insert(focus_sessions).values(open());
    await violates(db.insert(focus_sessions).values(open()), 'focus_sessions_open_key');
    await violates(
      db.insert(focus_sessions).values(open({ state: 'paused', paused_at: minutes(5) })),
      'focus_sessions_open_key',
    );
    await violates(
      db.insert(focus_sessions).values(open({ mode: 'timer', item_id: null })),
      'focus_sessions_open_key',
    );
  });

  test('ended sessions do not count: a user has many of them and one open', async () => {
    await endAll();
    await db.insert(focus_sessions).values([session(), session(), open()]);
  });

  test('another user of the tenant, and a user of another tenant, have their own open session', async () => {
    await endAll();
    await db.insert(focus_sessions).values(open());
    await db.insert(focus_sessions).values(open({ user_id: SARA, device_id: DEVICE(SARA) }));
    await db.insert(focus_sessions).values(
      open({
        tenant_id: B,
        user_id: HASSAN,
        device_id: DEVICE(HASSAN),
        workspace_id: WORKSPACE(B),
        item_id: ITEM(B),
      }),
    );
  });

  test('ending the open session and starting its continuation in one transaction is allowed (F5.7 Behavior 7)', async () => {
    await endAll();
    const desktop = open();
    await db.insert(focus_sessions).values(desktop);
    const phone = open({ started_at: minutes(20), continued_from_id: desktop.id });
    await app.withTenant({ tenantId: A, userId: MONA }, async (tx) => {
      await tx
        .update(focus_sessions)
        .set({ state: 'ended', ended_at: minutes(20), outcome: 'partial' })
        .where(eq(focus_sessions.id, desktop.id));
      await tx.insert(focus_sessions).values(phone);
    });
    const rows = await db
      .select({ id: focus_sessions.id, state: focus_sessions.state })
      .from(focus_sessions)
      .where(and(eq(focus_sessions.user_id, MONA), ne(focus_sessions.state, 'ended')));
    expect(rows).toEqual([{ id: phone.id, state: 'active' }]);
  });

  test('two devices that start at once leave one open session: the second waits for the first and is refused', async () => {
    await endAll();
    const [laptop, phone] = [new pg.Client(ownerUrl), new pg.Client(ownerUrl)];
    await Promise.all([laptop.connect(), phone.connect()]);
    try {
      const insert = (device: pg.Client, id: string) =>
        device.query(
          `INSERT INTO focus_sessions (id, tenant_id, user_id, workspace_id, device_id, mode, started_at)
           VALUES ($1, $2, $3, $4, $5, 'focus', $6)`,
          [id, A, MONA, WORKSPACE(A), DEVICE(MONA), START],
        );
      await laptop.query('BEGIN');
      await phone.query('BEGIN');
      await insert(laptop, fresh());
      const second = insert(phone, fresh()).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      await laptop.query('COMMIT');
      expect(await second).toMatchObject({ constraint: 'focus_sessions_open_key' });
      await phone.query('ROLLBACK');
    } finally {
      await Promise.all([laptop.end(), phone.end()]);
    }
    const rows = await db
      .select({ id: focus_sessions.id })
      .from(focus_sessions)
      .where(and(eq(focus_sessions.user_id, MONA), ne(focus_sessions.state, 'ended')));
    expect(rows).toHaveLength(1);
  });
});

describe('[§2.7] the constraints of focus_sessions', () => {
  test('a new session is active, unpaused, on devices, and has no end, outcome or next step', async () => {
    await endAll();
    const [row] = await db
      .insert(focus_sessions)
      .values({
        id: fresh(),
        tenant_id: A,
        user_id: MONA,
        workspace_id: WORKSPACE(A),
        device_id: DEVICE(MONA),
        mode: 'timer',
        started_at: START,
      })
      .returning();
    expect(row).toMatchObject({
      state: 'active',
      paused_ms: 0,
      in_window: true,
      item_id: null,
      planned_end_at: null,
      ended_at: null,
      outcome: null,
      next_step: null,
      continued_from_id: null,
    });
  });

  test('a session has ended_at exactly when it has ended', async () => {
    await endAll();
    await violates(
      db.insert(focus_sessions).values(session({ ended_at: null })),
      'focus_sessions_ended_check',
    );
    await violates(
      db.insert(focus_sessions).values(open({ ended_at: minutes(10), outcome: null })),
      'focus_sessions_ended_check',
    );
    await violates(
      db
        .insert(focus_sessions)
        .values(open({ state: 'paused', paused_at: minutes(5), ended_at: minutes(10) })),
      'focus_sessions_ended_check',
    );
  });

  test('only an ended session has an outcome; an ended timer may have none', async () => {
    await endAll();
    await violates(
      db.insert(focus_sessions).values(open({ outcome: 'done' })),
      'focus_sessions_outcome_check',
    );
    await db.insert(focus_sessions).values(session({ mode: 'timer', outcome: null }));
  });

  test('a session ends no earlier, and is planned to end later, than it started', async () => {
    await violates(
      db.insert(focus_sessions).values(session({ ended_at: minutes(-1) })),
      'focus_sessions_ended_at_check',
    );
    await violates(
      db.insert(focus_sessions).values(session({ planned_end_at: START })),
      'focus_sessions_planned_end_at_check',
    );
    // Stopped the moment it started, and open-ended.
    await db.insert(focus_sessions).values(session({ ended_at: START, planned_end_at: null }));
  });

  test('[T5.7-02] a session has paused_at exactly while it is paused, no earlier than its start', async () => {
    await endAll();
    await violates(
      db.insert(focus_sessions).values(open({ state: 'paused' })),
      'focus_sessions_paused_at_check',
    );
    await violates(
      db.insert(focus_sessions).values(open({ paused_at: minutes(5) })),
      'focus_sessions_paused_at_check',
    );
    await violates(
      db.insert(focus_sessions).values(session({ paused_at: minutes(5) })),
      'focus_sessions_paused_at_check',
    );
    await violates(
      db.insert(focus_sessions).values(open({ state: 'paused', paused_at: minutes(-1) })),
      'focus_sessions_paused_at_check',
    );
    const row = open({ state: 'paused', paused_at: START });
    await db.insert(focus_sessions).values(row);
    // Resuming clears it and adds the pause.
    await db
      .update(focus_sessions)
      .set({ state: 'active', paused_at: null, paused_ms: 60_000 })
      .where(eq(focus_sessions.id, row.id));
  });

  test('paused time is not negative', async () => {
    await violates(
      db.insert(focus_sessions).values(session({ paused_ms: -1 })),
      'focus_sessions_paused_ms_check',
    );
  });

  test('the next step is one line of text, not empty and not longer than the limit', async () => {
    await violates(
      db.insert(focus_sessions).values(session({ next_step: '' })),
      'focus_sessions_next_step_check',
    );
    await violates(
      db.insert(focus_sessions).values(session({ next_step: 'x'.repeat(FOCUS_NEXT_STEP_MAX + 1) })),
      'focus_sessions_next_step_check',
    );
    await db.insert(focus_sessions).values(session({ next_step: 'ن'.repeat(FOCUS_NEXT_STEP_MAX) }));
  });

  test('a continuation names an earlier session of its tenant, never itself', async () => {
    const earlier = session();
    await db.insert(focus_sessions).values(earlier);
    await db.insert(focus_sessions).values(session({ continued_from_id: earlier.id }));
    const self = fresh();
    await violates(
      db.insert(focus_sessions).values(session({ id: self, continued_from_id: self })),
      'focus_sessions_continued_from_check',
    );
    await violates(
      db.insert(focus_sessions).values(session({ continued_from_id: fresh() })),
      'focus_sessions_continued_from_fk',
    );
  });

  test('user, item, workspace and device all belong to the tenant of the session', async () => {
    await violates(
      db.insert(focus_sessions).values(session({ user_id: HASSAN })),
      'focus_sessions_user_fk',
    );
    await violates(
      db.insert(focus_sessions).values(session({ item_id: ITEM(B) })),
      'focus_sessions_item_fk',
    );
    await violates(
      db.insert(focus_sessions).values(session({ workspace_id: WORKSPACE(B) })),
      'focus_sessions_workspace_fk',
    );
    await violates(
      db.insert(focus_sessions).values(session({ device_id: DEVICE(HASSAN) })),
      'focus_sessions_device_fk',
    );
  });
});

describe('[F0.4-AC3] the tenant policy', () => {
  test("a tenant neither reads nor writes another tenant's sessions", async () => {
    const theirs = session({
      tenant_id: B,
      user_id: HASSAN,
      device_id: DEVICE(HASSAN),
      workspace_id: WORKSPACE(B),
      item_id: ITEM(B),
    });
    await db.insert(focus_sessions).values(theirs);
    await app.withTenant({ tenantId: A, userId: MONA }, async (tx) => {
      const seen = await tx
        .select({ id: focus_sessions.id })
        .from(focus_sessions)
        .where(eq(focus_sessions.id, theirs.id));
      expect(seen).toEqual([]);
      const changed = await tx
        .update(focus_sessions)
        .set({ next_step: 'x' })
        .where(eq(focus_sessions.id, theirs.id))
        .returning({ id: focus_sessions.id });
      expect(changed).toEqual([]);
    });
    await expect(
      app.withTenant({ tenantId: A, userId: MONA }, (tx) =>
        tx.insert(focus_sessions).values({ ...theirs, id: fresh() }),
      ),
    ).rejects.toThrow();
  });
});

describe('[§2.13] what reaches devices', () => {
  test('the sweep keeps open sessions and those ended within 90 days on devices, and moving the window is no change', async () => {
    const now = new Date('2027-06-01T03:30:00.000Z');
    const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
    const stamp = new Date('2027-01-01T00:00:00.000Z');
    const where = {
      tenant_id: B,
      user_id: HASSAN,
      device_id: DEVICE(HASSAN),
      workspace_id: WORKSPACE(B),
      item_id: ITEM(B),
      updated_at: stamp,
    };
    await db.delete(focus_sessions).where(eq(focus_sessions.tenant_id, B));
    const [forgotten, recent, old] = [fresh(), fresh(), fresh()];
    await db.insert(focus_sessions).values([
      // Open for 200 days: still the running timer, whatever its age.
      open({ ...where, id: forgotten, started_at: ago(200), planned_end_at: null }),
      session({
        ...where,
        id: recent,
        started_at: ago(89),
        ended_at: ago(89),
        planned_end_at: null,
      }),
      session({ ...where, id: old, started_at: ago(91), ended_at: ago(91), planned_end_at: null }),
    ]);
    await sweepWindows(ops, { now });
    const rows = await db
      .select({
        id: focus_sessions.id,
        in_window: focus_sessions.in_window,
        updated_at: focus_sessions.updated_at,
      })
      .from(focus_sessions)
      .where(eq(focus_sessions.tenant_id, B));
    expect(Object.fromEntries(rows.map(({ id, in_window }) => [id, in_window]))).toEqual({
      [forgotten]: true,
      [recent]: true,
      [old]: false,
    });
    expect(rows.every(({ updated_at }) => updated_at.getTime() === stamp.getTime())).toBe(true);
  });

  test('any other change of a session moves updated_at, so PowerSync sends it again', async () => {
    await endAll();
    const row = open({ updated_at: new Date('2027-01-01T00:00:00.000Z') });
    await db.insert(focus_sessions).values(row);
    await db
      .update(focus_sessions)
      .set({ state: 'paused', paused_at: minutes(1), paused_ms: 60_000 })
      .where(eq(focus_sessions.id, row.id));
    const [after] = await db
      .select({ updated_at: focus_sessions.updated_at })
      .from(focus_sessions)
      .where(eq(focus_sessions.id, row.id));
    expect(after?.updated_at.getTime()).toBeGreaterThan(Date.parse('2027-01-01T00:00:00.000Z'));
  });
});
