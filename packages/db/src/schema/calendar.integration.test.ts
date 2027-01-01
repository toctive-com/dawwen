// SPDX-License-Identifier: AGPL-3.0-only
// Ramadan, the Eids and days off (02-architecture §2.7, §2.1 reference data, E7 F7.2, T7.2-01): who reads and writes
// the curated rows of the system tenant, the constraints of the table, and the window of devices. The generic checks of
// every table are in rls.integration.test.ts.
import {
  type CalendarOverrideRow,
  calendarProvider,
  HOLIDAY_KEYS,
  HOLIDAYS,
  SYSTEM_TENANT_ID,
} from '@dawwen/core';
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
/** `dawwen_app` without the wrapper of database.ts, which keeps only the code of an error and not its message. */
let appClient: pg.Client;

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
  appClient = new pg.Client({ connectionString: urls.appUrl });
  await appClient.connect();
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
  await Promise.all([app.close(), ops.close(), client.end(), appClient.end()]);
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

/**
 * Runs one statement as `dawwen_app` in the scope of a tenant, as `withTenant` sets it, and rolls back. Gives the rows,
 * or the code and message of the database's error.
 */
async function asApp(
  tenantId: string,
  text: string,
  values: unknown[] = [],
): Promise<{ rows: Record<string, unknown>[] } | { code: string; message: string }> {
  await appClient.query('BEGIN');
  try {
    await appClient.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const { rows } = await appClient.query<Record<string, unknown>>(text, values);
    return { rows };
  } catch (error) {
    const { code = '', message = '' } = error as { code?: string; message?: string };
    return { code, message };
  } finally {
    await appClient.query('ROLLBACK');
  }
}

/** Refused by row-level security, not by a missing right: the message names a policy check. */
const BY_POLICY = /violates row-level security policy/;
/** Refused by the restrictive guard of reference data itself. */
const BY_GUARD = /violates row-level security policy "system_write" for table "calendar_overrides"/;
/** Refused because the role has no right on the table: no policy is asked. */
const BY_GRANT = /permission denied for table/;
/** An error of `asApp` with that code and a message that matches. */
const refusal = (message: RegExp): { code: string; message: string } => ({
  code: DENIED,
  message: expect.stringMatching(message) as string,
});

const COLUMNS = `id, tenant_id, kind, name, start_date, end_date, source, created_by`;
const insertRow = (row: Row) => ({
  text: `INSERT INTO calendar_overrides (${COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  values: [
    row.id,
    row.tenant_id,
    row.kind,
    row.name,
    row.start_date,
    row.end_date,
    row.source,
    JSON.stringify(row.created_by),
  ],
});

const tenantsSeen = async (db: Database, tenantId: string) =>
  (
    await db.withTenant({ tenantId }, (tx) =>
      tx.selectDistinct({ tenant: calendar_overrides.tenant_id }).from(calendar_overrides),
    )
  )
    .map(({ tenant }) => tenant)
    .sort();

describe('[F7.2] reference data of the system tenant', () => {
  const curated = holiday();
  const own = dayOff();
  const curatedNow = async () =>
    (
      await client.query<Record<string, unknown>>(
        'SELECT * FROM calendar_overrides WHERE id = $1',
        [curated.id],
      )
    ).rows;
  let before: unknown[];

  beforeAll(async () => {
    await ops.withTenant(SYSTEM, (tx) => tx.insert(calendar_overrides).values(curated));
    await app.withTenant({ tenantId: A }, (tx) => tx.insert(calendar_overrides).values(own));
    await app.withTenant({ tenantId: B }, (tx) =>
      tx
        .insert(calendar_overrides)
        .values(dayOff({ tenant_id: B, created_by: { kind: 'system' } })),
    );
    before = await curatedNow();
  });

  test('every tenant reads its own rows and the curated ones, never those of another tenant', async () => {
    expect(await tenantsSeen(app, A)).toEqual([SYSTEM_TENANT_ID, A].sort());
    expect(await tenantsSeen(app, B)).toEqual([SYSTEM_TENANT_ID, B].sort());
  });

  test('a policy refuses the application a new row of the system tenant, also in its scope', async () => {
    const { text, values } = insertRow(holiday());
    // In its own scope the tenant policy refuses it before the guard is asked.
    expect(await asApp(A, text, values)).toMatchObject(refusal(BY_POLICY));
    expect(await asApp(SYSTEM_TENANT_ID, text, values)).toMatchObject(refusal(BY_GUARD));
    // The same through the wrapper of the application.
    const error = await failure(
      app.withTenant(SYSTEM, (tx) => tx.insert(calendar_overrides).values(holiday())),
    );
    expect(codeOf(error)).toBe(DENIED);
  });

  test('the guard refuses the application a change of a curated row in the scope of the system tenant', async () => {
    const rename = `UPDATE calendar_overrides SET name = 'غير' WHERE id = $1 RETURNING id`;
    // In its own scope the curated row is only readable, so nothing matches.
    expect(await asApp(A, rename, [curated.id])).toEqual({ rows: [] });
    expect(await asApp(SYSTEM_TENANT_ID, rename, [curated.id])).toMatchObject(refusal(BY_GUARD));
    expect(await curatedNow()).toEqual(before);
  });

  test('a policy refuses the application moving a row into the system tenant', async () => {
    const move = `UPDATE calendar_overrides SET tenant_id = $1, source = 'curated' WHERE id = $2 RETURNING id`;
    // From its own scope: the tenant policy's WITH CHECK.
    expect(await asApp(A, move, [SYSTEM_TENANT_ID, own.id])).toMatchObject(refusal(BY_POLICY));
    // In the system scope the tenant policy lets a row of the system tenant through, so only the guard is left. The
    // rows that the application can change there are the system tenant's own: the curated one.
    expect(await asApp(SYSTEM_TENANT_ID, move, [SYSTEM_TENANT_ID, curated.id])).toMatchObject(
      refusal(BY_GUARD),
    );
    expect(await curatedNow()).toEqual(before);
  });

  test('an upsert on the id of a curated row changes nothing, in either scope', async () => {
    const upsert = (row: Row) => {
      const { text, values } = insertRow(row);
      return [
        `${text} ON CONFLICT (id) DO UPDATE SET name = 'غير', start_date = EXCLUDED.start_date RETURNING id`,
        values,
      ] as const;
    };
    // As a row of its own tenant: the curated row is not one that it may update.
    expect(await asApp(A, ...upsert({ ...own, id: curated.id }))).toMatchObject(refusal(BY_POLICY));
    // As a row of the system tenant, in its scope: the guard refuses the new row and the update alike.
    expect(
      await asApp(SYSTEM_TENANT_ID, ...upsert({ ...curated, start_date: '2027-01-01' })),
    ).toMatchObject(refusal(BY_GUARD));
    expect(await curatedNow()).toEqual(before);
  });

  test('the application has no right to delete (removal is a tombstone), so no policy is asked', async () => {
    for (const tenantId of [A, SYSTEM_TENANT_ID]) {
      expect(await asApp(tenantId, 'DELETE FROM calendar_overrides'), tenantId).toMatchObject(
        refusal(BY_GRANT),
      );
    }
    expect(await curatedNow()).toEqual(before);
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

  // The guard is also on the catalog, but there the missing right refuses first: the application only reads models.
  test('the application has no right to add a model, also in the system scope', async () => {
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
    expect(
      await asApp(
        SYSTEM_TENANT_ID,
        'INSERT INTO ai_model_catalog (id, tenant_id) VALUES ($1, $2)',
        [fresh(), SYSTEM_TENANT_ID],
      ),
    ).toMatchObject(refusal(BY_GRANT));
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

  test('a holiday key has the format of the built-in keys, and only a holiday has one', async () => {
    for (const key of HOLIDAY_KEYS) {
      const kind = HOLIDAYS[key].kind;
      await owner
        .insert(calendar_overrides)
        .values(dayOff({ kind, holiday_key: key, name: HOLIDAYS[key].name }));
    }
    // A key that a later build adds is stored too: its format is checked, not the list.
    await owner
      .insert(calendar_overrides)
      .values(dayOff({ kind: 'public_holiday', holiday_key: 'new_holiday_2030' }));
    for (const bad of [
      'June_30',
      'june-30',
      'june__30',
      '_june',
      'june_',
      '30_june',
      'عيد',
      '',
      'x'.repeat(41),
    ]) {
      await refuses(
        dayOff({ kind: 'public_holiday', holiday_key: bad }),
        'calendar_overrides_holiday_key_check',
      );
    }
    await refuses(
      dayOff({ kind: 'company_day_off', holiday_key: 'july_23' }),
      'calendar_overrides_holiday_key_check',
    );
  });
});

test('[F7.2] core/calendar reads a stored decree move by its holiday key, whatever its name', async () => {
  const move = dayOff({
    tenant_id: B,
    kind: 'public_holiday',
    holiday_key: 'armed_forces_day',
    name: 'إجازة رسمية',
    start_date: '2031-10-09',
    end_date: '2031-10-09',
  });
  await owner.insert(calendar_overrides).values(move);
  const stored = await owner
    .select()
    .from(calendar_overrides)
    .where(eq(calendar_overrides.id, move.id));
  const rows: CalendarOverrideRow[] = stored.map((row) => ({
    ...row,
    confirmed_at: row.confirmed_at?.toISOString() ?? null,
    updated_at: row.updated_at.toISOString(),
    deleted_at: row.deleted_at?.toISOString() ?? null,
  }));
  const days = calendarProvider({ rows }).days(
    { year: 2031, month: 10, day: 1 },
    { year: 2031, month: 10, day: 31 },
  );
  // The owner's day replaces 6 October; without the key, «إجازة رسمية» would stand beside it.
  expect(days.map(({ key, source, start }) => [key, source, start.day])).toEqual([
    ['armed_forces_day', 'user', 9],
  ]);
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
