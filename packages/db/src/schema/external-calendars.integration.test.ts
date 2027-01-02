// SPDX-License-Identifier: AGPL-3.0-only
// The tables of connected external calendars (02-architecture §2.10, §2.13, §2.14.3, E4 F4.6, T4.6-02, migration
// 0040): their constraints, the D-068 CHECK, the tenant-matched keys, the owner that never changes, the window of the
// events and the tenant policy. A device checks the calendar row through DEVICE_ROWS (packages/core external.test.ts);
// the generic row-level security of every table is in rls.integration.test.ts.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import { withNameNorm } from '../commands/repo.js';
import {
  calendar_accounts,
  calendar_events,
  calendar_links,
  calendars,
  items,
  tenant_secrets,
  tenants,
  users,
  workspaces,
} from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
/** The owner of each tenant, and a second user of tenant A. */
const [MONA, SARA, HASSAN] = [testId(10), testId(11), testId(12)] as const;
/** A workspace, an item and a secret of each tenant. */
const [SHOP, SHOP_B, TASK, TASK_B, SECRET, SECRET_B] = [
  testId(20),
  testId(21),
  testId(22),
  testId(23),
  testId(24),
  testId(25),
] as const;
const DAY_MS = 86_400_000;

let postgres: TestPostgres;
let client: pg.Client;
let db: NodePgDatabase;
let app: Database;
let ops: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  db = drizzle(client);
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
  for (const [tenant_id, people, shop, task, secret] of [
    [A, [MONA, SARA], SHOP, TASK, SECRET],
    [B, [HASSAN], SHOP_B, TASK_B, SECRET_B],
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
    }
    const created_by = { kind: 'system' } as const;
    await db.insert(workspaces).values(
      withNameNorm({
        id: shop,
        tenant_id,
        name: 'المطعم',
        kind: 'business',
        sort_key: 'a0',
        created_by,
      }),
    );
    await db.insert(items).values({
      id: task,
      tenant_id,
      workspace_id: shop,
      type: 'event',
      title: 'اجتماع المورد',
      start_at: new Date('2027-01-10T10:00:00.000Z'),
      end_at: new Date('2027-01-10T11:00:00.000Z'),
      sort_key: 'a0',
      created_by,
    });
    const bytes = Buffer.from([1]);
    await db.insert(tenant_secrets).values({
      id: secret,
      tenant_id,
      kind: 'calendar_oauth',
      ciphertext: bytes,
      dek_wrapped: bytes,
      key_version: 1,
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
  expect((error as Error | undefined)?.cause, constraint).toMatchObject({ constraint });
};

let next = 100;
const fresh = () => testId(next++);

type Account = typeof calendar_accounts.$inferInsert;
type Calendar = typeof calendars.$inferInsert;
type Event = typeof calendar_events.$inferInsert;
type Link = typeof calendar_links.$inferInsert;

const account = (change: Partial<Account> = {}): Account => ({
  id: fresh(),
  tenant_id: A,
  user_id: MONA,
  provider: 'google',
  account_email: `mona+${next}@example.com`,
  secret_id: SECRET,
  ...change,
});
const calendar = (account_id: string, change: Partial<Calendar> = {}): Calendar => ({
  id: fresh(),
  tenant_id: A,
  user_id: MONA,
  account_id,
  external_id: `calendar-${next}`,
  name: 'الشغل',
  ...change,
});
const event = (calendar_id: string, change: Partial<Event> = {}): Event => ({
  id: fresh(),
  tenant_id: A,
  user_id: MONA,
  calendar_id,
  provider_event_id: `event-${next}`,
  title: 'اجتماع المورد',
  start_at: new Date('2027-01-10T10:00:00.000Z'),
  end_at: new Date('2027-01-10T11:00:00.000Z'),
  organizer_is_self: false,
  ...change,
});
const link = (calendar_id: string, change: Partial<Link> = {}): Link => ({
  id: fresh(),
  tenant_id: A,
  user_id: MONA,
  calendar_id,
  item_id: TASK,
  external_event_id: `event-${next}`,
  origin: 'external',
  ...change,
});

/** A connected account of Mona with one calendar, in tenant A unless named. */
async function connected(tenant_id: string = A): Promise<{ account: string; calendar: string }> {
  const [user_id, secret_id] = tenant_id === A ? [MONA, SECRET] : [HASSAN, SECRET_B];
  const row = account({ tenant_id, user_id, secret_id });
  await db.insert(calendar_accounts).values(row);
  const cal = calendar(row.id, { tenant_id, user_id });
  await db.insert(calendars).values(cal);
  return { account: row.id, calendar: cal.id };
}

describe('[§2.10] calendar_accounts', () => {
  test('one connection per address and provider of a user; the address compares without case', async () => {
    const first = account({ account_email: 'Mona@Example.com' });
    await db.insert(calendar_accounts).values(first);
    await violates(
      db.insert(calendar_accounts).values(account({ account_email: 'mona@example.COM' })),
      'calendar_accounts_tenant_id_user_id_provider_account_email_key',
    );
    await db
      .insert(calendar_accounts)
      .values(account({ account_email: 'mona@example.com', provider: 'microsoft' }));
  });

  test('its credentials are a secret of its own tenant, and it has them until it is disconnected', async () => {
    await violates(
      db.insert(calendar_accounts).values(account({ secret_id: SECRET_B })),
      'calendar_accounts_secret_fk',
    );
    await violates(
      db.insert(calendar_accounts).values(account({ secret_id: null })),
      'calendar_accounts_secret_check',
    );
    await db.insert(calendar_accounts).values(account({ secret_id: null, status: 'disconnected' }));
  });

  test('belongs to a user of its tenant, and starts connected', async () => {
    await violates(
      db.insert(calendar_accounts).values(account({ user_id: HASSAN })),
      'calendar_accounts_user_fk',
    );
    const [row] = await db.insert(calendar_accounts).values(account()).returning();
    expect(row).toMatchObject({ status: 'connected', last_error: null });
  });

  test('keeps a short error, never an empty one', async () => {
    await violates(
      db.insert(calendar_accounts).values(account({ last_error: '' })),
      'calendar_accounts_last_error_check',
    );
    await violates(
      db.insert(calendar_accounts).values(account({ last_error: 'x'.repeat(501) })),
      'calendar_accounts_last_error_check',
    );
    await db
      .insert(calendar_accounts)
      .values(account({ status: 'error', last_error: 'invalid_grant' }));
  });
});

describe('[D-068] calendars', () => {
  test('a new calendar is read-only and not the target; the "Dawwen" calendar is always written to', async () => {
    const { account: id } = await connected();
    const [row] = await db.insert(calendars).values(calendar(id)).returning();
    expect(row).toMatchObject({ sync_direction: 'read', is_dawwen_target: false, color: null });
    await violates(
      db.insert(calendars).values(calendar(id, { is_dawwen_target: true })),
      'calendars_dawwen_target_check',
    );
    const target = calendar(id, { is_dawwen_target: true, sync_direction: 'read_write' });
    await db.insert(calendars).values(target);
    // Turning its writing off would break D-068.
    await violates(
      db.update(calendars).set({ sync_direction: 'read' }).where(eq(calendars.id, target.id)),
      'calendars_dawwen_target_check',
    );
  });

  test('one "Dawwen" calendar per account; another account has its own', async () => {
    const { account: first } = await connected();
    const { account: second } = await connected();
    const target = { is_dawwen_target: true, sync_direction: 'read_write' } as const;
    await db.insert(calendars).values(calendar(first, target));
    await violates(
      db.insert(calendars).values(calendar(first, target)),
      'calendars_dawwen_target_key',
    );
    await db.insert(calendars).values(calendar(second, target));
    // An opted-in main calendar (D-081) is written to without being the target.
    await db.insert(calendars).values(calendar(first, { sync_direction: 'read_write' }));
  });

  test("a provider's calendar is in an account once", async () => {
    const { account: id } = await connected();
    await db.insert(calendars).values(calendar(id, { external_id: 'primary' }));
    await violates(
      db.insert(calendars).values(calendar(id, { external_id: 'primary' })),
      'calendars_tenant_id_account_id_external_id_key',
    );
  });

  test('belongs to an account and a workspace of its tenant', async () => {
    const { account: theirs } = await connected(B);
    await violates(db.insert(calendars).values(calendar(theirs)), 'calendars_account_fk');
    const { account: id } = await connected();
    await violates(
      db.insert(calendars).values(calendar(id, { workspace_id: SHOP_B })),
      'calendars_workspace_fk',
    );
    await violates(
      db.insert(calendars).values(calendar(id, { user_id: HASSAN })),
      'calendars_user_fk',
    );
    await db.insert(calendars).values(calendar(id, { workspace_id: SHOP, color: 'teal' }));
  });

  test('a push channel has its token and its end, and is unique across tenants', async () => {
    const { account: id } = await connected();
    const channel = {
      push_channel_id: 'channel-1',
      push_token_hash: Buffer.from([7]),
      push_expires_at: new Date('2027-01-09T00:00:00.000Z'),
    };
    await violates(
      db.insert(calendars).values(calendar(id, { push_channel_id: 'channel-0' })),
      'calendars_push_check',
    );
    await violates(
      db.insert(calendars).values(calendar(id, { ...channel, push_expires_at: null })),
      'calendars_push_check',
    );
    await db.insert(calendars).values(calendar(id, channel));
    const { account: theirs } = await connected(B);
    await violates(
      db.insert(calendars).values(calendar(theirs, { ...channel, tenant_id: B, user_id: HASSAN })),
      'calendars_push_channel_id_key',
    );
  });

  test('has a name of one line', async () => {
    const { account: id } = await connected();
    await violates(db.insert(calendars).values(calendar(id, { name: '' })), 'calendars_name_check');
    await violates(
      db.insert(calendars).values(calendar(id, { name: 'x'.repeat(256) })),
      'calendars_name_check',
    );
    await violates(
      db.insert(calendars).values(calendar(id, { external_id: '' })),
      'calendars_external_id_check',
    );
  });
});

describe('[F4.6 Behavior 4] calendar_events', () => {
  test('organizer_is_self has no default: every writer states it (D-073)', async () => {
    const { calendar: id } = await connected();
    const { organizer_is_self: _, ...unstated } = event(id);
    const error = await db
      .insert(calendar_events)
      .values(unstated as Event)
      .then(
        () => undefined,
        (reason: unknown) => reason,
      );
    expect((error as Error | undefined)?.cause).toMatchObject({
      code: '23502',
      column: 'organizer_is_self',
    });
  });

  test('a new event is confirmed, without attendees, not promoted, and on devices until the sweep says', async () => {
    const { calendar: id } = await connected();
    const [row] = await db.insert(calendar_events).values(event(id)).returning();
    expect(row).toMatchObject({
      status: 'confirmed',
      my_response: null,
      attendee_count: 0,
      all_day: false,
      promoted_item_id: null,
      in_window: true,
      deleted_at: null,
    });
  });

  test("a provider's event is in a calendar once; the same meeting in another calendar is a row of its own", async () => {
    const { calendar: work } = await connected();
    const { calendar: home } = await connected();
    const shared = { provider_event_id: 'meeting', ical_uid: 'uid-1@example.com' };
    await db.insert(calendar_events).values(event(work, shared));
    await violates(
      db.insert(calendar_events).values(event(work, shared)),
      'calendar_events_tenant_id_calendar_id_provider_event_id_key',
    );
    await db.insert(calendar_events).values(event(home, shared));
  });

  test('an instance has its series and its key; an event of its own has neither', async () => {
    const { calendar: id } = await connected();
    const key = new Date('2027-01-10T10:00:00.000Z');
    await violates(
      db.insert(calendar_events).values(event(id, { recurring_event_id: 'weekly' })),
      'calendar_events_instance_check',
    );
    await violates(
      db.insert(calendar_events).values(event(id, { original_start: key })),
      'calendar_events_instance_check',
    );
    await db
      .insert(calendar_events)
      .values(event(id, { recurring_event_id: 'weekly', original_start: key }));
  });

  test('ends no earlier than it starts, and counts no fewer than no attendees', async () => {
    const { calendar: id } = await connected();
    await violates(
      db
        .insert(calendar_events)
        .values(event(id, { end_at: new Date('2027-01-10T09:59:59.999Z') })),
      'calendar_events_end_at_check',
    );
    await violates(
      db.insert(calendar_events).values(event(id, { attendee_count: -1 })),
      'calendar_events_attendee_count_check',
    );
    await violates(
      db.insert(calendar_events).values(event(id, { provider_event_id: '' })),
      'calendar_events_provider_event_id_check',
    );
  });

  test('belongs to a calendar, a workspace and an item of its tenant', async () => {
    const { calendar: theirs } = await connected(B);
    await violates(db.insert(calendar_events).values(event(theirs)), 'calendar_events_calendar_fk');
    const { calendar: id } = await connected();
    await violates(
      db.insert(calendar_events).values(event(id, { workspace_id: SHOP_B })),
      'calendar_events_workspace_fk',
    );
    await violates(
      db.insert(calendar_events).values(event(id, { promoted_item_id: TASK_B })),
      'calendar_events_promoted_item_fk',
    );
    await violates(
      db.insert(calendar_events).values(event(id, { user_id: HASSAN })),
      'calendar_events_user_fk',
    );
    await db
      .insert(calendar_events)
      .values(event(id, { workspace_id: SHOP, promoted_item_id: TASK }));
  });
});

describe('[§2.14.3] calendar_links', () => {
  test('a link maps a whole event or one instance of a series', async () => {
    const { calendar: id } = await connected();
    await db
      .insert(calendar_links)
      .values(link(id, { origin: 'dawwen', recurring_event_id: null }));
    await db.insert(calendar_links).values(
      link(id, {
        origin: 'dawwen',
        recurring_event_id: 'series',
        instance_key: new Date('2027-01-11T08:00:00.000Z'),
      }),
    );
    await violates(
      db
        .insert(calendar_links)
        .values(link(id, { instance_key: new Date('2027-01-11T08:00:00.000Z') })),
      'calendar_links_instance_check',
    );
  });

  test("a provider's event is linked once per calendar; one item may have two links", async () => {
    const { calendar: work } = await connected();
    const { calendar: home } = await connected();
    await db.insert(calendar_links).values(link(work, { external_event_id: 'meeting' }));
    await violates(
      db.insert(calendar_links).values(link(work, { external_event_id: 'meeting' })),
      'calendar_links_event_instance_key',
    );
    await db.insert(calendar_links).values(link(home, { external_event_id: 'meeting' }));
  });

  test('a series and instances of it that share its event id are linked each once (CalDAV UID, two promotions)', async () => {
    const { calendar: id } = await connected();
    const series = { external_event_id: 'weekly-uid', recurring_event_id: 'weekly-uid' };
    const [first, second] = [
      new Date('2027-01-11T08:00:00.000Z'),
      new Date('2027-01-18T08:00:00.000Z'),
    ];
    await db
      .insert(calendar_links)
      .values(link(id, { ...series, recurring_event_id: null, origin: 'dawwen' }));
    await db.insert(calendar_links).values(link(id, { ...series, instance_key: first }));
    await db.insert(calendar_links).values(link(id, { ...series, instance_key: second }));
    const key = 'calendar_links_event_instance_key';
    // The same instance again, and the whole series again (NULL is not distinct), are refused.
    await violates(
      db.insert(calendar_links).values(link(id, { ...series, instance_key: first })),
      key,
    );
    await violates(
      db.insert(calendar_links).values(link(id, { ...series, recurring_event_id: null })),
      key,
    );
  });

  test('belongs to a calendar and an item of its tenant', async () => {
    const { calendar: theirs } = await connected(B);
    await violates(db.insert(calendar_links).values(link(theirs)), 'calendar_links_calendar_fk');
    const { calendar: id } = await connected();
    await violates(
      db.insert(calendar_links).values(link(id, { item_id: TASK_B })),
      'calendar_links_item_fk',
    );
    await violates(
      db.insert(calendar_links).values(link(id, { external_event_id: '' })),
      'calendar_links_external_event_id_check',
    );
  });
});

describe('[§2.1] owners and disconnects', () => {
  test('the owner of a calendar, an event or a link never changes', async () => {
    const { calendar: id } = await connected();
    const e = event(id);
    const l = link(id);
    await db.insert(calendar_events).values(e);
    await db.insert(calendar_links).values(l);
    for (const update of [
      db.update(calendars).set({ user_id: SARA }).where(eq(calendars.id, id)),
      db.update(calendar_events).set({ user_id: SARA }).where(eq(calendar_events.id, e.id)),
      db.update(calendar_links).set({ user_id: SARA }).where(eq(calendar_links.id, l.id)),
    ]) {
      const error = await update.then(
        () => undefined,
        (reason: unknown) => (reason as Error).cause,
      );
      expect(error).toMatchObject({ code: '23000' });
      expect(String(error)).toMatch(/user_id of calendar/);
    }
  });

  test('deleting an account deletes its calendars, events and links; the promoted item stays (Behavior 7)', async () => {
    const { account: id, calendar: cal } = await connected();
    await db.insert(calendar_events).values(event(cal, { promoted_item_id: TASK }));
    await db.insert(calendar_links).values(link(cal));
    await db.delete(calendar_accounts).where(eq(calendar_accounts.id, id));
    const count = async (table: string) => {
      const { rows } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ${table} WHERE calendar_id = $1`,
        [cal],
      );
      return rows[0]?.n;
    };
    expect(await count('calendar_events')).toBe(0);
    expect(await count('calendar_links')).toBe(0);
    expect(await db.select().from(calendars).where(eq(calendars.id, cal))).toEqual([]);
    expect(await db.select({ id: items.id }).from(items).where(eq(items.id, TASK))).toHaveLength(1);
  });
});

describe('[§2.13] what reaches devices', () => {
  test('the sweep keeps the events of −60 … +60 days on devices, and moving the window is no change of an event', async () => {
    const { calendar: id } = await connected(B);
    const now = new Date('2027-03-01T03:30:00.000Z');
    const at = (days: number) => new Date(now.getTime() + days * DAY_MS);
    const stamp = new Date('2027-01-01T00:00:00.000Z');
    const ages = { past: -61, back: -60, today: 0, ahead: 60, later: 61, far: 180 } as const;
    const ids: Record<string, string> = Object.fromEntries(
      Object.keys(ages).map((name) => [name, fresh()]),
    );
    for (const [name, days] of Object.entries(ages)) {
      await db.insert(calendar_events).values(
        event(id, {
          id: ids[name] ?? fresh(),
          tenant_id: B,
          user_id: HASSAN,
          start_at: at(days),
          end_at: at(days),
          // A row that the writer put out of the window enters it with the sweep.
          in_window: days >= -60 && days <= 60 ? false : true,
          updated_at: stamp,
        }),
      );
    }
    await sweepWindows(ops, { now });
    const rows = await db
      .select({
        id: calendar_events.id,
        in_window: calendar_events.in_window,
        updated_at: calendar_events.updated_at,
      })
      .from(calendar_events)
      .where(eq(calendar_events.tenant_id, B));
    const inWindow = Object.fromEntries(rows.map(({ id: row, in_window }) => [row, in_window]));
    expect(
      Object.fromEntries(Object.entries(ids).map(([name, row]) => [name, inWindow[row]])),
    ).toEqual({
      past: false,
      back: true,
      today: true,
      ahead: true,
      later: false,
      far: false,
    });
    expect(rows.every(({ updated_at }) => updated_at.getTime() === stamp.getTime())).toBe(true);
  });

  test('any other change of an event moves updated_at, so PowerSync sends it again', async () => {
    const { calendar: id } = await connected();
    const row = event(id, { updated_at: new Date('2027-01-01T00:00:00.000Z') });
    await db.insert(calendar_events).values(row);
    await db
      .update(calendar_events)
      .set({ status: 'tentative' })
      .where(eq(calendar_events.id, row.id));
    const [after] = await db
      .select({ updated_at: calendar_events.updated_at })
      .from(calendar_events)
      .where(eq(calendar_events.id, row.id));
    expect(after?.updated_at.getTime()).toBeGreaterThan(Date.parse('2027-01-01T00:00:00.000Z'));
  });
});

describe('[§2.1] the tenant policy', () => {
  test("the application sees only its tenant's accounts, calendars, events and links", async () => {
    const { calendar: theirs } = await connected(B);
    await db
      .insert(calendar_events)
      .values(event(theirs, { tenant_id: B, user_id: HASSAN, title: 'سرّي' }));
    await db
      .insert(calendar_links)
      .values(link(theirs, { tenant_id: B, user_id: HASSAN, item_id: TASK_B }));
    await app.withTenant({ tenantId: A, userId: MONA }, async (tx) => {
      for (const table of ['calendar_accounts', 'calendars', 'calendar_events', 'calendar_links']) {
        const { rows } = await tx.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE tenant_id <> ${A}`,
        );
        expect(rows, table).toEqual([{ n: 0 }]);
      }
      // Writing into another tenant is refused by the policy.
      await expect(
        tx
          .insert(calendar_accounts)
          .values(account({ tenant_id: B, user_id: HASSAN, secret_id: SECRET_B })),
      ).rejects.toMatchObject({ cause: { code: '42501' } });
    });
  });

  test('the indexes that the readers need exist', async () => {
    const { rows } = await client.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE tablename IN ('calendars', 'calendar_events', 'calendar_links')`,
    );
    expect(rows.map(({ indexname }) => indexname)).toEqual(
      expect.arrayContaining([
        'calendar_events_tenant_id_user_id_start_at_idx',
        'calendar_events_tenant_id_ical_uid_idx',
        'calendar_events_tenant_id_calendar_id_recurring_event_id_idx',
        'calendar_events_tenant_id_promoted_item_id_idx',
        'calendar_links_tenant_id_item_id_idx',
        'calendars_dawwen_target_key',
        'calendars_push_channel_id_key',
      ]),
    );
  });
});
