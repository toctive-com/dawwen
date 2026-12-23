// SPDX-License-Identifier: AGPL-3.0-only
// POST /v1/sync/upload against a real Postgres. The cases of the executor are in packages/sync; these check the route.
import type { DeviceSession } from '@dawwen/core';
import { createDatabase, type Database, migrate, schema } from '@dawwen/db';
import { testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../app.js';
import type { SessionResolver } from '../session/session.js';

const { devices, sync_commands, tenants, user_settings, users } = schema;

const phone: DeviceSession = { tenantId: testId(1), userId: testId(11), deviceId: testId(21) };
const stranger: DeviceSession = { tenantId: testId(2), userId: testId(12), deviceId: testId(22) };

/** Test seam until sign-in (T0.4-04): the bearer token names the device. */
const sessions: SessionResolver = {
  resolve: ({ headers }) =>
    Promise.resolve(
      { 'Bearer phone': phone, 'Bearer stranger': stranger }[String(headers.authorization)],
    ),
};

let postgres: TestPostgres;
let owner: pg.Client;
let database: Database;
let app: NestFastifyApplication;

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const [n, { tenantId, userId, deviceId }] of [phone, stranger].entries()) {
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    const all = drizzle(owner);
    const common = { tenant_id: tenantId, locale: 'ar', timezone: 'Africa/Cairo' } as const;
    await all.insert(tenants).values({ id: tenantId, name: 'x' });
    await all
      .insert(users)
      .values({ ...common, id: userId, email: 'a@example.com', display_name: 'x', role: 'owner' });
    await all.insert(user_settings).values({ ...common, id: testId(31 + n), user_id: userId });
    await all.insert(devices).values({
      id: deviceId,
      tenant_id: tenantId,
      user_id: userId,
      platform: 'android',
      form_factor: 'phone',
      locale: 'ar',
    });
  }
  database = createDatabase(appUrl, { max: 2, onError: () => undefined });
  app = await createApp({ database, sessions, oldestBuilds: { android: 5 } });
  await app.init();
}, 120_000);

afterAll(async () => {
  await app.close();
  await database.close();
  await owner.end();
  await postgres.stop();
});

const command = (n: number, name: string, args: unknown) => ({
  id: testId(100 + n),
  name,
  v: 1,
  args,
  client_seq: n,
  issued_at: '2026-12-23T09:00:00.000Z',
  device_id: phone.deviceId,
  build_id: 'android-4',
});

const upload = (who: string, commands: unknown[]) =>
  app.inject({
    method: 'POST',
    url: '/v1/sync/upload',
    headers: { authorization: `Bearer ${who}`, 'x-dawwen-build': 'android-6' },
    payload: { sent_at: '2026-12-23T09:30:00.000Z', commands },
  });

const outcome = (id: string, status: string, error_code: string | null = null) => ({
  id,
  status,
  error_code,
  root_command_id: null,
  root_error_code: null,
  id_remap: null,
});

test('[F0.5-AC2] an upload runs the commands of the device and answers one outcome per command', async () => {
  const batch = [
    command(1, 'settings.update', { group: 'general', patch: { numerals: 'arab' } }),
    // Online only.
    command(2, 'settings.setFlag', { flag: 'x', on: true }),
    command(3, 'settings.update', { group: 'general', patch: { numerals: 7 } }),
  ];
  const response = await upload('phone', batch);
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({
    outcomes: [
      outcome(testId(101), 'applied'),
      outcome(testId(102), 'rejected', 'E_NOT_CLIENT_CALLABLE'),
      outcome(testId(103), 'rejected', 'E_INVALID_ARGS'),
    ],
  });
  // A command of an older build, sent by an updated app, is accepted (§3.4 rule 15).
  const rows = await drizzle(owner)
    .select({ build_id: sync_commands.build_id, device_id: sync_commands.device_id })
    .from(sync_commands)
    .where(eq(sync_commands.tenant_id, phone.tenantId));
  expect(rows).toEqual(Array(3).fill({ build_id: 'android-4', device_id: phone.deviceId }));
  const [settings] = await drizzle(owner)
    .select({ numerals: user_settings.numerals })
    .from(user_settings)
    .where(eq(user_settings.user_id, phone.userId));
  expect(settings).toEqual({ numerals: 'arab' });

  // [F0.5-AC4] the same upload again.
  const again = await upload('phone', batch);
  expect(again.json()).toEqual(response.json());
});

test('a device of another tenant sees neither the rows nor the outcomes of this one', async () => {
  const response = await upload('stranger', [
    {
      ...command(1, 'settings.update', { group: 'general', patch: { theme: 'dark' } }),
      device_id: stranger.deviceId,
    },
  ]);
  // The id of a command of the other tenant: refused, without its outcome.
  expect(response.json()).toEqual({
    outcomes: [outcome(testId(101), 'rejected', 'E_ALREADY_EXISTS')],
  });
  const [settings] = await drizzle(owner)
    .select({ theme: user_settings.theme })
    .from(user_settings)
    .where(eq(user_settings.user_id, stranger.userId));
  expect(settings?.theme).not.toBe('dark');
});

test('an upload from an app below the oldest build is refused as a whole', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/sync/upload',
    headers: { authorization: 'Bearer phone', 'x-dawwen-build': 'android-4' },
    payload: {
      sent_at: '2026-12-23T09:30:00.000Z',
      commands: [command(9, 'settings.update', { group: 'general', patch: { numerals: 'latn' } })],
    },
  });
  expect(response.statusCode).toBe(426);
  const { rows } = await owner.query('SELECT count(*)::int AS n FROM sync_commands WHERE id = $1', [
    testId(109),
  ]);
  expect(rows).toEqual([{ n: 0 }]);
});
