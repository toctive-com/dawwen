// SPDX-License-Identifier: AGPL-3.0-only
// Ramadan, the Eids and days off (02-architecture §2.7, §2.1 reference data, E7 F7.2, T7.2-01): who reads and writes
// the curated rows of the system tenant, the constraints of the table, and the window of devices. The generic checks of
// every table are in rls.integration.test.ts.
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, inArray } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import { ai_model_catalog, calendar_overrides, tenants, users } from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
const USER_A = testId(10);
const DENIED = '42501';
const SYSTEM = { tenantId: SYSTEM_TENANT_ID };

let postgres: TestPostgres;
let client: pg.Client;
let owner: NodePgDatabase;
let app: Database;
let ops: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  owner = drizzle(client);
  const options = { max: 1, onError: () => undefined };
  app = createDatabase(urls.appUrl, options);
  ops = createDatabase(urls.opsUrl, options);
  for (const id of [A, B]) await owner.insert(tenants).values({ id, name: id });
  await owner.insert(users).values({
    id: USER_A,
    tenant_id: A,
    email: 'mona@example.com',
    display_name: 'منى',
    locale: 'ar',
    timezone: 'Africa/Cairo',
    role: 'owner',
  });
}, 120_000);
afterAll(async () => {
  await Promise.all([app.close(), ops.close(), client.end()]);
  await postgres.stop();
}, CONTAINER_STOP_MS);

let next = 100;
const fresh = () => testId(next++);

type Row = typeof calendar_overrides.$inferInsert;

/** A day off of tenant A. */
const dayOff = (fields: Partial<Row> = {}): Row => ({
  id: fresh(),
  tenant_id: A,
  kind: 'company_day_off',
  name: 'جرد المخزن',
  start_date: '2027-01-14',
  end_date: '2027-01-14',
  source: 'user',
  created_by: { kind: 'user', user_id: USER_A },
  ...fields,
});

/** A national holiday of the built-in list (D-041). */
const holiday = (fields: Partial<Row> = {}): Row =>
  dayOff({
    tenant_id: SYSTEM_TENANT_ID,
    kind: 'public_holiday',
    name: 'عيد الثورة',
    name_alt: 'Revolution Day',
    start_date: '2027-07-23',
    end_date: '2027-07-23',
    source: 'curated',
    created_by: { kind: 'system' },
    ...fields,
  });

/** The code of the database's error, also when Drizzle wraps it. */
const codeOf = (error: unknown): string | undefined => {
  const { code, cause } = (error ?? {}) as { code?: string; cause?: { code?: string } };
  return code ?? cause?.code;
};
const constraintOf = (error: unknown): string | undefined =>
  (
    (error as { cause?: { constraint?: string } } | undefined)?.cause ??
    (error as { constraint?: string })
  )?.constraint;
const failure = (query: PromiseLike<unknown>) =>
  Promise.resolve(query).then(
    () => undefined,
    (error: unknown) => error ?? new Error('rejected'),
  );

const tenantsSeen = async (db: Database, tenantId: string) =>
  (
    await db.withTenant({ tenantId }, (tx) =>
      tx.selectDistinct({ tenant: calendar_overrides.tenant_id }).from(calendar_overrides),
    )
  )
    .map(({ tenant }) => tenant)
    .sort();

describe('[F7.2] reference data of the system tenant', () => {
  beforeAll(async () => {
    await ops.withTenant(SYSTEM, (tx) => tx.insert(calendar_overrides).values(holiday()));
    await app.withTenant({ tenantId: A }, (tx) => tx.insert(calendar_overrides).values(dayOff()));
    await app.withTenant({ tenantId: B }, (tx) =>
      tx
        .insert(calendar_overrides)
        .values(dayOff({ tenant_id: B, created_by: { kind: 'system' } })),
    );
  });

  test('every tenant reads its own rows and the curated ones, never those of another tenant', async () => {
    expect(await tenantsSeen(app, A)).toEqual([SYSTEM_TENANT_ID, A].sort());
    expect(await tenantsSeen(app, B)).toEqual([SYSTEM_TENANT_ID, B].sort());
  });

  test('the application adds no row to the system tenant, also in its scope', async () => {
    for (const tenantId of [A, SYSTEM_TENANT_ID]) {
      const error = await failure(
        app.withTenant({ tenantId }, (tx) => tx.insert(calendar_overrides).values(holiday())),
      );
      expect(codeOf(error), tenantId).toBe(DENIED);
    }
  });

  test('the application changes no curated row, also in the scope of the system tenant', async () => {
    const rename = (tenantId: string) =>
      app.withTenant({ tenantId }, (tx) =>
        tx
          .update(calendar_overrides)
          .set({ name: 'غير' })
          .where(eq(calendar_overrides.tenant_id, SYSTEM_TENANT_ID))
          .returning({ id: calendar_overrides.id }),
      );
    // In its own scope the curated rows are only readable, so nothing matches.
    expect(await rename(A)).toEqual([]);
    expect(codeOf(await failure(rename(SYSTEM_TENANT_ID)))).toBe(DENIED);
    // Nor does it move its own row there.
    const move = app.withTenant({ tenantId: A }, (tx) =>
      tx
        .update(calendar_overrides)
        .set({ tenant_id: SYSTEM_TENANT_ID, source: 'curated' })
        .where(eq(calendar_overrides.tenant_id, A)),
    );
    expect(codeOf(await failure(move))).toBe(DENIED);
  });

  test('the application deletes no row: removal is a tombstone', async () => {
    for (const tenantId of [A, SYSTEM_TENANT_ID]) {
      const error = await failure(
        app.withTenant({ tenantId }, (tx) => tx.delete(calendar_overrides)),
      );
      expect(codeOf(error), tenantId).toBe(DENIED);
    }
  });

  test('the jobs write curated rows only in the scope of the system tenant', async () => {
    const error = await failure(
      ops.withTenant({ tenantId: A }, (tx) => tx.insert(calendar_overrides).values(holiday())),
    );
    expect(codeOf(error)).toBe(DENIED);
    const moved = await ops.withTenant(SYSTEM, (tx) =>
      tx
        .update(calendar_overrides)
        .set({ start_date: '2027-07-22', end_date: '2027-07-22' })
        .where(eq(calendar_overrides.tenant_id, SYSTEM_TENANT_ID))
        .returning({ start: calendar_overrides.start_date }),
    );
    expect(moved).toEqual([{ start: '2027-07-22' }]);
  });

  test('the model catalog keeps its rule: the application writes no model, also in the system scope', async () => {
    const error = await failure(
      app.withTenant(SYSTEM, (tx) =>
        tx.insert(ai_model_catalog).values({
          id: fresh(),
          tenant_id: SYSTEM_TENANT_ID,
          model_id: 'test/model',
          kind: 'chat',
          path: 'chat',
          capabilities: ['chat'],
          price: {},
          has_batch: false,
          has_zdr: false,
          first_seen: new Date(),
          last_seen: new Date(),
        }),
      ),
    );
    expect(codeOf(error)).toBe(DENIED);
  });
});

describe('[F7.2] constraints', () => {
  const refuses = async (row: Row, constraint: string) => {
    const error = await failure(owner.insert(calendar_overrides).values(row));
    expect(constraintOf(error), constraint).toBe(constraint);
  };

  test('a row ends on or after its start', async () => {
    await refuses(
      dayOff({ start_date: '2027-01-14', end_date: '2027-01-13' }),
      'calendar_overrides_dates_check',
    );
  });

  test('a name is neither blank nor longer than 100 characters', async () => {
    await refuses(dayOff({ name: '  ' }), 'calendar_overrides_name_check');
    await refuses(dayOff({ name_alt: 'x'.repeat(101) }), 'calendar_overrides_name_check');
  });

  test('only the system tenant has curated rows, and it has no others', async () => {
    await refuses(dayOff({ source: 'curated' }), 'calendar_overrides_curated_check');
    await refuses(holiday({ source: 'user' }), 'calendar_overrides_curated_check');
  });

  test('a computed row is a Ramadan or an Eid of a Hijri year, once per tenant', async () => {
    const ramadan = (fields: Partial<Row> = {}) =>
      dayOff({
        kind: 'ramadan',
        name: 'رمضان',
        start_date: '2027-02-08',
        end_date: '2027-03-09',
        hijri_year: 1448,
        source: 'computed',
        created_by: { kind: 'system' },
        ...fields,
      });
    await refuses(ramadan({ hijri_year: null }), 'calendar_overrides_computed_check');
    await refuses(ramadan({ kind: 'public_holiday' }), 'calendar_overrides_computed_check');
    await refuses(ramadan({ hijri_year: 1300 }), 'calendar_overrides_hijri_year_check');
    await owner.insert(calendar_overrides).values(ramadan());
    await refuses(ramadan(), 'calendar_overrides_tenant_id_computed_key');
    // The owner's shift is a row of its own, which wins over the computed one (`core/calendar`).
    await owner
      .insert(calendar_overrides)
      .values(ramadan({ source: 'user', start_date: '2027-02-09', end_date: '2027-03-10' }));
  });

  test('a personal day off names a user of its tenant', async () => {
    await refuses(
      dayOff({ kind: 'personal_day_off', user_id: testId(999) }),
      'calendar_overrides_user_fk',
    );
    await owner
      .insert(calendar_overrides)
      .values(dayOff({ kind: 'personal_day_off', user_id: USER_A }));
  });
});

test('[F7.2] devices hold the rows that start from two years before to two years after, curated ones included', async () => {
  const now = new Date('2027-06-01T00:00:00Z');
  const rows = {
    old: dayOff({ start_date: '2025-05-01', end_date: '2025-05-01' }),
    lastYear: dayOff({ start_date: '2026-01-01', end_date: '2026-01-01' }),
    nextYear: dayOff({ start_date: '2028-12-31', end_date: '2028-12-31' }),
    far: dayOff({ start_date: '2029-07-01', end_date: '2029-07-01' }),
    curatedOld: holiday({ start_date: '2024-07-23', end_date: '2024-07-23' }),
  };
  await owner.insert(calendar_overrides).values(Object.values(rows));
  const read = async () => {
    const found = await owner
      .select({
        id: calendar_overrides.id,
        in_window: calendar_overrides.in_window,
        updated_at: calendar_overrides.updated_at,
      })
      .from(calendar_overrides)
      .where(
        inArray(
          calendar_overrides.id,
          Object.values(rows).map(({ id }) => id),
        ),
      );
    const byId = new Map(found.map((row) => [row.id, row]));
    return Object.fromEntries(Object.entries(rows).map(([key, { id }]) => [key, byId.get(id)]));
  };
  const before = await read();
  await sweepWindows(ops, { now });
  const after = await read();
  expect(
    Object.fromEntries(Object.entries(after).map(([key, row]) => [key, row?.in_window])),
  ).toEqual({
    old: false,
    lastYear: true,
    nextYear: true,
    far: false,
    curatedOld: false,
  });
  // The sweep alone is no change that devices download again.
  expect(after.old?.updated_at).toEqual(before.old?.updated_at);
});
