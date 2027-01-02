// SPDX-License-Identifier: AGPL-3.0-only
// The table of logged time (02-architecture §2.7, §2.13, §3.4 rule 7, E6 F6.5, T5.7-02, migration 0041): its
// constraints, the insert-only trigger with its set-once columns, its tenant keys and its window. A device checks the
// same constraints through DEVICE_ROWS (packages/core); the generic row-level security of every table is in
// rls.integration.test.ts.
import { TIME_ENTRY_NOTE_MAX } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { withNameNorm } from '../commands/repo.js';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import {
  calendar_accounts,
  calendar_links,
  calendars,
  devices,
  focus_sessions,
  items,
  tenant_secrets,
  tenants,
  time_entries,
  users,
  workspaces,
} from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
const [MONA, HASSAN] = [testId(10), testId(11)] as const;
/** The workspace, task and ended focus session of each tenant's owner. */
const WORKSPACE = (tenant: string) => testId(tenant === A ? 30 : 31);
const ITEM = (tenant: string) => testId(tenant === A ? 40 : 41);
const SESSION = (tenant: string) => testId(tenant === A ? 50 : 51);
/** A calendar of each tenant's owner, and the link of the task to one of its events. */
const CALENDAR = (tenant: string) => testId(tenant === A ? 60 : 61);
const LINK = (tenant: string) => testId(tenant === A ? 70 : 71);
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
  const created_by = { kind: 'system' } as const;
  for (const [tenant_id, user_id] of [
    [A, MONA],
    [B, HASSAN],
  ] as const) {
    await db.insert(tenants).values({ id: tenant_id, name: tenant_id });
    await db.insert(users).values({
      id: user_id,
      tenant_id,
      email: `${user_id}@example.com`,
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role: 'owner',
    });
    const device = testId(user_id === MONA ? 20 : 21);
    await db.insert(devices).values({
      id: device,
      tenant_id,
      user_id,
      platform: 'android',
      form_factor: 'phone',
      locale: 'ar',
    });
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
    await db.insert(focus_sessions).values({
      id: SESSION(tenant_id),
      tenant_id,
      user_id,
      item_id: ITEM(tenant_id),
      workspace_id: WORKSPACE(tenant_id),
      device_id: device,
      mode: 'focus',
      started_at: START,
      ended_at: minutes(50),
      state: 'ended',
      outcome: 'done',
    });
    const [secret, account] = [
      testId(user_id === MONA ? 80 : 81),
      testId(user_id === MONA ? 90 : 91),
    ];
    const bytes = Buffer.from([1]);
    await db.insert(tenant_secrets).values({
      id: secret,
      tenant_id,
      kind: 'calendar_oauth',
      ciphertext: bytes,
      dek_wrapped: bytes,
      key_version: 1,
    });
    await db.insert(calendar_accounts).values({
      id: account,
      tenant_id,
      user_id,
      provider: 'google',
      account_email: `${user_id}@example.com`,
      secret_id: secret,
    });
    await db.insert(calendars).values({
      id: CALENDAR(tenant_id),
      tenant_id,
      user_id,
      account_id: account,
      external_id: 'work',
      name: 'الشغل',
    });
    await db.insert(calendar_links).values({
      id: LINK(tenant_id),
      tenant_id,
      user_id,
      calendar_id: CALENDAR(tenant_id),
      item_id: ITEM(tenant_id),
      external_event_id: 'supplier-meeting',
      origin: 'external',
    });
  }
}, 120_000);
afterAll(async () => {
  await ops.close();
  await client.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const errorOf = async (query: PromiseLike<unknown>) => {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  return (error as Error | undefined)?.cause ?? error;
};
const violates = async (query: PromiseLike<unknown>, constraint: string) => {
  expect(await errorOf(query), constraint).toMatchObject({ constraint });
};

let next = 100;
const fresh = () => testId(next++);
const START = new Date('2026-12-29T09:00:00.000Z');
const minutes = (n: number) => new Date(START.getTime() + n * 60_000);

type Entry = typeof time_entries.$inferInsert;
/** A 20-minute focus stretch of Mona on the item of tenant A. */
const entry = (change: Partial<Entry> = {}): Entry => ({
  id: fresh(),
  tenant_id: A,
  user_id: MONA,
  workspace_id: WORKSPACE(A),
  item_id: ITEM(A),
  focus_session_id: SESSION(A),
  started_at: START,
  ended_at: minutes(20),
  source: 'focus',
  ...change,
});

describe('[§2.7] the constraints of time_entries', () => {
  test('a new entry is sure, unconfirmed, live and on devices', async () => {
    const row = entry();
    await db.insert(time_entries).values(row);
    const [stored] = await db.select().from(time_entries).where(eq(time_entries.id, row.id));
    expect(stored).toMatchObject({
      confidence: 1,
      note: null,
      confirmed_at: null,
      voids_entry_id: null,
      deleted_at: null,
      in_window: true,
    });
  });

  test('an entry ends after it starts: no empty or backwards span', async () => {
    await violates(
      db.insert(time_entries).values(entry({ ended_at: START })),
      'time_entries_span_check',
    );
    await violates(
      db.insert(time_entries).values(entry({ ended_at: minutes(-1) })),
      'time_entries_span_check',
    );
  });

  test('confidence is between 0 and 1', async () => {
    await violates(
      db.insert(time_entries).values(entry({ confidence: 1.5 })),
      'time_entries_confidence_check',
    );
    await violates(
      db.insert(time_entries).values(entry({ confidence: -0.1 })),
      'time_entries_confidence_check',
    );
    await db.insert(time_entries).values(entry({ confidence: 0.5 }));
  });

  test('the note is text within its limit, and an entry never voids itself', async () => {
    await violates(db.insert(time_entries).values(entry({ note: '' })), 'time_entries_note_check');
    await violates(
      db.insert(time_entries).values(entry({ note: 'ن'.repeat(TIME_ENTRY_NOTE_MAX + 1) })),
      'time_entries_note_check',
    );
    const id = fresh();
    await violates(
      db.insert(time_entries).values(entry({ id, voids_entry_id: id })),
      'time_entries_voids_entry_check',
    );
    // A trim (F6.5 Behavior 5): a replacement that voids the first entry.
    const first = entry();
    await db.insert(time_entries).values(first);
    await db
      .insert(time_entries)
      .values(entry({ voids_entry_id: first.id, source: 'manual', ended_at: minutes(10) }));
  });

  test('user, workspace, item, calendar link, session and voided entry all belong to the tenant of the entry', async () => {
    const other = entry({
      tenant_id: B,
      user_id: HASSAN,
      workspace_id: WORKSPACE(B),
      item_id: ITEM(B),
      calendar_link_id: LINK(B),
      focus_session_id: SESSION(B),
    });
    await db.insert(time_entries).values(other);
    await violates(
      db.insert(time_entries).values(entry({ user_id: HASSAN })),
      'time_entries_user_fk',
    );
    await violates(
      db.insert(time_entries).values(entry({ workspace_id: WORKSPACE(B) })),
      'time_entries_workspace_fk',
    );
    await violates(
      db.insert(time_entries).values(entry({ item_id: ITEM(B) })),
      'time_entries_item_fk',
    );
    await violates(
      db.insert(time_entries).values(entry({ calendar_link_id: LINK(B) })),
      'time_entries_calendar_link_fk',
    );
    await violates(
      db.insert(time_entries).values(entry({ focus_session_id: SESSION(B) })),
      'time_entries_focus_session_fk',
    );
    await violates(
      db.insert(time_entries).values(entry({ voids_entry_id: other.id })),
      'time_entries_voids_entry_fk',
    );
  });

  test('a deleted calendar link leaves the time: the entry loses its link and nothing else (02 §13)', async () => {
    const calendar = fresh();
    const link = fresh();
    const [account] = await db
      .select({ id: calendar_accounts.id })
      .from(calendar_accounts)
      .where(eq(calendar_accounts.tenant_id, A));
    await db.insert(calendars).values({
      id: calendar,
      tenant_id: A,
      user_id: MONA,
      account_id: account?.id ?? '',
      external_id: 'home',
      name: 'البيت',
    });
    await db.insert(calendar_links).values({
      id: link,
      tenant_id: A,
      user_id: MONA,
      calendar_id: calendar,
      item_id: ITEM(A),
      external_event_id: 'family-visit',
      origin: 'external',
    });
    const row = entry({ source: 'calendar', focus_session_id: null, calendar_link_id: link });
    await db.insert(time_entries).values(row);
    const update = (change: Partial<Entry>) =>
      errorOf(db.update(time_entries).set(change).where(eq(time_entries.id, row.id)));
    // Another link, or an emptied link with any other change, is still a change of the entry.
    expect(await update({ calendar_link_id: LINK(A) })).toMatchObject({
      code: '23000',
      message: 'A time entry never changes',
    });
    expect(await update({ calendar_link_id: null, confidence: 0.5 })).toMatchObject({
      code: '23000',
      message: 'A time entry loses its calendar link with no other change',
    });
    expect(await update({ calendar_link_id: null, in_window: false })).toMatchObject({
      code: '23000',
    });
    const [before] = await db.select().from(time_entries).where(eq(time_entries.id, row.id));
    // Disconnecting the calendar deletes its links (ON DELETE CASCADE), which empties the entry's link alone.
    await db.delete(calendars).where(eq(calendars.id, calendar));
    const [after] = await db.select().from(time_entries).where(eq(time_entries.id, row.id));
    const { calendar_link_id, updated_at, ...rest } = after ?? ({} as NonNullable<typeof after>);
    expect(calendar_link_id).toBeNull();
    expect(before?.calendar_link_id).toBe(link);
    expect({ ...before, calendar_link_id: null, updated_at }).toEqual({
      ...rest,
      calendar_link_id: null,
      updated_at,
    });
  });
});

describe('[§3.4-7] insert-only, with confirmed_at and deleted_at set once', () => {
  test.each([
    ['started_at', { started_at: minutes(-5) }],
    ['ended_at', { ended_at: minutes(25) }],
    ['item_id', { item_id: null }],
    ['source', { source: 'manual' as const }],
    ['confidence', { confidence: 0.6 }],
    ['note', { note: 'x' }],
    ['focus_session_id', { focus_session_id: null }],
    ['calendar_link_id', { calendar_link_id: LINK(A) }],
  ])('a value never changes: %s', async (_, change) => {
    const row = entry();
    await db.insert(time_entries).values(row);
    expect(
      await errorOf(db.update(time_entries).set(change).where(eq(time_entries.id, row.id))),
    ).toMatchObject({ code: '23000', message: 'A time entry never changes' });
  });

  test('confirmed_at and deleted_at are set once, never moved or cleared; updated_at follows', async () => {
    const row = entry({
      source: 'inferred',
      confidence: 0.6,
      updated_at: new Date('2027-01-01T00:00:00.000Z'),
    });
    await db.insert(time_entries).values(row);
    const at = new Date('2027-01-02T10:00:00.000Z');
    await db.update(time_entries).set({ confirmed_at: at }).where(eq(time_entries.id, row.id));
    await db.update(time_entries).set({ deleted_at: at }).where(eq(time_entries.id, row.id));
    const [stored] = await db.select().from(time_entries).where(eq(time_entries.id, row.id));
    expect(stored?.updated_at.getTime()).toBeGreaterThan(Date.parse('2027-01-01T00:00:00.000Z'));
    for (const change of [
      { confirmed_at: null },
      { confirmed_at: new Date('2027-01-03T10:00:00.000Z') },
      { deleted_at: null },
      { deleted_at: new Date('2027-01-03T10:00:00.000Z') },
    ]) {
      expect(
        await errorOf(db.update(time_entries).set(change).where(eq(time_entries.id, row.id))),
      ).toMatchObject({
        code: '23000',
        message: 'The confirmation and the tombstone of a time entry are set once',
      });
    }
  });
});

describe('[§2.13] what reaches devices', () => {
  test('the sweep keeps entries that started within 90 days on devices, and moving the window is no change', async () => {
    const now = new Date('2027-06-01T03:30:00.000Z');
    const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
    const stamp = new Date('2027-01-01T00:00:00.000Z');
    await db.delete(time_entries).where(eq(time_entries.tenant_id, B));
    const common = {
      tenant_id: B,
      user_id: HASSAN,
      workspace_id: WORKSPACE(B),
      item_id: null,
      focus_session_id: null,
      updated_at: stamp,
    };
    const [recent, old] = [fresh(), fresh()];
    await db
      .insert(time_entries)
      .values([
        entry({ ...common, id: recent, started_at: ago(89), ended_at: ago(88) }),
        entry({ ...common, id: old, started_at: ago(91), ended_at: ago(90) }),
      ]);
    await sweepWindows(ops, { now });
    const rows = await db
      .select({
        id: time_entries.id,
        in_window: time_entries.in_window,
        updated_at: time_entries.updated_at,
      })
      .from(time_entries)
      .where(eq(time_entries.tenant_id, B));
    expect(Object.fromEntries(rows.map(({ id, in_window }) => [id, in_window]))).toEqual({
      [recent]: true,
      [old]: false,
    });
    expect(rows.every(({ updated_at }) => updated_at.getTime() === stamp.getTime())).toBe(true);
  });
});
