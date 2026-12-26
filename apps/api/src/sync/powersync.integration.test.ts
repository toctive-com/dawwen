// SPDX-License-Identifier: AGPL-3.0-only
// Devices sync end to end (T0.5-07, SPIKE-01 on this computer), through `startDeviceStack`: the API of this checkout,
// Postgres and PowerSync of infra/compose, and PowerSync's Node SDK with `@dawwen/sync/client` as each device. Needs Docker.
// SPIKE_ROWS=50000 measures the initial sync of the spike (docs/spikes/SPIKE-01.md). The conflict matrix on devices is in
// conflict-devices.integration.test.ts.
import { updateSettings } from '@dawwen/core';
import { schema, withNameNorm } from '@dawwen/db';
import { SyncClient, type SyncApi } from '@dawwen/sync/client';
import { testId } from '@dawwen/testing';
import type { PowerSyncDatabase } from '@powersync/node';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTokenKeys, generateSigningKeys } from '../auth/keys.js';
import type { SessionTokens } from '../auth/sessions.js';
import { addUser } from '../auth/testing/stack.js';
import {
  BUILD,
  type DeviceStack,
  newId,
  settled,
  startDeviceStack,
  until,
} from './testing/powersync.js';

const A = { tenant: testId(601), user: testId(602), email: 'sync-a@example.com' };
const B = { tenant: testId(701), user: testId(702), email: 'sync-b@example.com' };
const ROWS = Number(process.env['SPIKE_ROWS'] ?? 2000);

let devices: DeviceStack;
const signIn = (email: string) => devices.signIn(email);
const apiOf = (session: SessionTokens, build?: string) => devices.apiOf(session, build);
const newDevice = (session: SessionTokens, build?: string, api?: SyncApi) =>
  devices.newDevice(session, { build, api });

let people = 0;
/** A user of their own in tenant A, so the settings and limits of one test stay out of the next. */
async function newPerson(): Promise<{ user: string; email: string }> {
  people += 1;
  const person = { user: testId(6100 + people), email: `sync-${people}@example.com` };
  await addUser(devices.owner, A.tenant, person.user, person.email);
  return person;
}

const localSettings = async (db: PowerSyncDatabase) =>
  (
    await db.getAll<{ theme: string; numerals: string; locale: string }>(
      'SELECT * FROM user_settings',
    )
  )[0];

const serverSettings = async (user: string) =>
  (
    await devices.owner
      .select()
      .from(schema.user_settings)
      .where(eq(schema.user_settings.user_id, user))
  )[0];

beforeAll(async () => {
  devices = await startDeviceStack({
    project: 'dawwen-sync-client-test',
    oldestBuilds: { web: 5 },
    seed: async (owner) => {
      for (const { tenant, user, email } of [A, B]) {
        await owner.insert(schema.tenants).values({ id: tenant, name: 'x' });
        await addUser(owner, tenant, user, email);
      }
      // Rows of another tenant, which must never reach A's devices (F0.5 AC 5).
      await owner.insert(schema.workspaces).values(
        withNameNorm({
          id: newId(),
          tenant_id: B.tenant,
          name: 'ورشة النجارة',
          kind: 'business',
          sort_key: 'a0',
          created_by: { kind: 'system' },
        }),
      );
    },
  });
}, 600_000);

afterAll(() => devices?.close(), 120_000);

describe('a device syncs through the API and PowerSync', { timeout: 120_000 }, () => {
  test('[F0.5-AC5] the first sync brings the rows of its own user and tenant, and none of another tenant', async () => {
    const { client, db } = await newDevice(await signIn(A.email));
    await client.connect();
    await db.waitForFirstSync();
    expect(await localSettings(db)).toMatchObject({ locale: 'en', theme: 'system' });
    const names = await db.getAll<{ name: string }>('SELECT name FROM workspaces');
    expect(names.map(({ name }) => name)).not.toContain('ورشة النجارة');
  });

  test('a change made offline shows at once, is uploaded when the device is back, and stays', async () => {
    const person = await newPerson();
    const { client, db } = await newDevice(await signIn(person.email));
    await client.connect();
    await db.waitForFirstSync();
    await client.disconnect();
    await client.write(updateSettings, { group: 'general', patch: { numerals: 'arab' } });
    expect(await localSettings(db)).toMatchObject({ numerals: 'arab' });
    expect(client.status$.get().pending).toBe(1);
    await client.connect();
    await settled(client);
    expect(await serverSettings(person.user)).toMatchObject({ numerals: 'arab' });
    // The server's row replaced the optimistic one, and the server wrote the history of it.
    expect(await localSettings(db)).toMatchObject({ numerals: 'arab' });
    const [log] = await devices.owner
      .select()
      .from(schema.sync_commands)
      .where(eq(schema.sync_commands.user_id, person.user));
    expect(log).toMatchObject({ status: 'applied', build_id: BUILD });
  });

  test('[F0.5-AC1] two offline devices change different fields of one row; both keep both changes', async () => {
    const person = await newPerson();
    const session = await signIn(person.email);
    const phone = await newDevice(session);
    const laptop = await newDevice(await signIn(person.email));
    for (const { client, db } of [phone, laptop]) {
      await client.connect();
      await db.waitForFirstSync();
      await client.disconnect();
    }
    await phone.client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    await laptop.client.write(updateSettings, { group: 'general', patch: { numerals: 'latn' } });
    const started = Date.now();
    await Promise.all([phone.client.connect(), laptop.client.connect()]);
    for (const { db } of [phone, laptop]) {
      await until(
        'both changes on the device',
        async () => {
          const local = await localSettings(db);
          return local?.theme === 'dark' && local.numerals === 'latn' ? true : undefined;
        },
        10_000,
      );
    }
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(await serverSettings(person.user)).toMatchObject({ theme: 'dark', numerals: 'latn' });
  });

  test('[F0.5-AC12] a command the server does not know is kept, and the device gets the server row back', async () => {
    const person = await newPerson();
    const { client, db } = await newDevice(await signIn(person.email));
    await client.connect();
    await settled(client);
    const before = (await localSettings(db))?.theme;
    const other = before === 'light' ? 'dark' : 'light';
    // What an app of another version would queue: a local change and a command that this server does not have.
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE user_settings SET theme = ?', [other]);
      await tx.execute(
        `INSERT INTO client_commands (id, name, v, args, client_seq, issued_at, device_id, build_id)
         VALUES (?, 'settings.renamed', 1, '{}', 1000, ?, ?, ?)`,
        [newId(), new Date().toISOString(), newId(), BUILD],
      );
    });
    expect((await localSettings(db))?.theme).toBe(other);
    await settled(client);
    // Rolled back by the server's row, kept for the next build.
    await until('the server theme on the device', async () =>
      (await localSettings(db))?.theme === before ? true : undefined,
    );
    expect(client.status$.get().kept).toBe(1);
    const [kept] = await db.getAll<{ code: string; name: string }>(
      'SELECT code, name FROM local_rejected_commands',
    );
    expect(kept).toMatchObject({ code: 'E_UNKNOWN_COMMAND', name: 'settings.renamed' });
  });

  test('[F0.5-AC12] an app below the oldest build gets no stream, keeps its refused upload, and the update sends it', async () => {
    const person = await newPerson();
    const session = await signIn(person.email);
    const { client, db } = await newDevice(session, 'web-4');
    // Never synced, so it has no row to change: only the command waits.
    await db.execute(
      `INSERT INTO client_commands (id, name, v, args, client_seq, issued_at, device_id, build_id)
       VALUES (?, 'settings.update', 1, ?, 1, ?, ?, 'web-4')`,
      [
        newId(),
        JSON.stringify({ group: 'general', patch: { theme: 'light' } }),
        new Date().toISOString(),
        session.device_id,
      ],
    );
    await client.connect();
    await until('the update banner', () =>
      Promise.resolve(client.status$.get().updateRequired ? true : undefined),
    );
    expect(db.currentStatus.connected).toBe(false);
    // The 426 of the upload moved the command out of the queue, into the kept ones.
    await until('the kept command', () =>
      Promise.resolve(client.status$.get().kept === 1 ? true : undefined),
    );
    expect(client.status$.get().pending).toBe(0);
    const [kept] = await db.getAll<{ code: string; rejected_build: string }>(
      'SELECT code, rejected_build FROM local_rejected_commands',
    );
    expect(kept).toEqual({ code: 'E_CLIENT_TOO_OLD', rejected_build: 'web-4' });
    expect((await serverSettings(person.user))?.theme).toBe('system');

    // The update: the same database, a build that the server accepts.
    await client.disconnect();
    const updated = new SyncClient({
      db,
      api: apiOf(session, BUILD),
      powerSyncUrl: devices.stack.powerSyncUrl,
      session: { tenantId: session.tenant_id, userId: session.user_id },
      deviceId: session.device_id,
      buildId: BUILD,
    });
    await updated.connect();
    expect(await updated.replayRejected()).toBe(1);
    await settled(updated);
    expect(updated.status$.get()).toMatchObject({ kept: 0, pending: 0, updateRequired: false });
    expect((await serverSettings(person.user))?.theme).toBe('light');
    await until('the theme on the device', async () =>
      (await localSettings(db))?.theme === 'light' ? true : undefined,
    );
  });

  test('[F0.5-AC12] a command that ran, whose answer was lost before the build was refused, does not run again after the update', async () => {
    const person = await newPerson();
    const session = await signIn(person.email);
    const accepted = apiOf(session, 'web-7');
    // The server raised its oldest build between the first upload and the retry.
    const refused = apiOf(session, 'web-4');
    let isLost = false;
    const api: SyncApi = {
      token: accepted.token,
      upload: async (request) => {
        if (isLost) return refused.upload(request);
        isLost = true;
        await accepted.upload(request);
        throw new Error('The connection broke before the answer arrived');
      },
    };
    const { client, db } = await newDevice(session, 'web-7', api);
    await client.connect();
    await db.waitForFirstSync();
    const id = await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    await until('the kept command', () =>
      Promise.resolve(client.status$.get().kept === 1 ? true : undefined),
    );
    const runs = async () =>
      (
        await devices.owner
          .select({ id: schema.sync_commands.id })
          .from(schema.sync_commands)
          .where(eq(schema.sync_commands.user_id, person.user))
      ).map((row) => row.id);
    expect(await runs()).toEqual([id]);

    // The update sends it again under its id, and the server answers with what it stored (rule 10).
    await client.disconnect();
    const remote = apiOf(session, 'web-8');
    const updated = new SyncClient({
      db,
      api: remote,
      powerSyncUrl: devices.stack.powerSyncUrl,
      session: { tenantId: session.tenant_id, userId: session.user_id },
      deviceId: session.device_id,
      buildId: 'web-8',
    });
    await updated.connect();
    expect(await updated.replayRejected()).toBe(1);
    await settled(updated);
    expect(remote.uploads.flatMap(({ commands }) => commands.map((command) => command.id))).toEqual(
      [id],
    );
    expect(await runs()).toEqual([id]);
    expect(updated.status$.get()).toMatchObject({ kept: 0, pending: 0 });
    expect((await serverSettings(person.user))?.theme).toBe('dark');
  });
});

describe(
  '[F0.4-AC10] the running PowerSync accepts only tokens for PowerSync',
  { timeout: 60_000 },
  () => {
    const stream = (token: string) =>
      fetch(`${devices.stack.powerSyncUrl}/sync/stream`, {
        method: 'POST',
        headers: { authorization: `Token ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          buckets: [],
          include_checksum: true,
          raw_data: true,
          client_id: newId(),
        }),
        signal: AbortSignal.timeout(20_000),
      });
    const claims = { sub: A.user, tenant_id: A.tenant, device_id: newId() };

    test('the token of GET /v1/sync/token opens a stream', async () => {
      const { email } = await newPerson();
      const { token } = await apiOf(await signIn(email)).token();
      const response = await stream(token);
      expect(response.status).toBe(200);
      await response.body?.cancel();
    });

    test('an access token of the API (aud=api) is refused', async () => {
      const response = await stream(await devices.keys.sign('api', claims, new Date()));
      expect(response.status).toBe(401);
      expect(await response.text()).toContain('aud');
    });

    test('a token signed by a key that the JWKS does not serve is refused', async () => {
      const other = await createTokenKeys(await generateSigningKeys());
      const response = await stream(await other.sign('powersync', claims, new Date()));
      expect(response.status).toBe(401);
    });
  },
);

describe(`SPIKE-01: the first sync of ${ROWS} rows`, { timeout: 600_000 }, () => {
  test('a new device has every row', async () => {
    const person = await newPerson();
    await devices.owner.execute(sql`
      INSERT INTO workspaces (id, tenant_id, name, name_norm, kind, sort_key, created_by)
      SELECT gen_random_uuid(), ${A.tenant}, 'مساحة ' || n, 'مساحه ' || n, 'business', 'a' || n,
        '{"kind":"system"}'
        FROM generate_series(1, ${ROWS}) AS n`);
    const expected = Number(
      (
        await devices.owner.execute(
          sql`SELECT count(*) AS n FROM workspaces WHERE tenant_id = ${A.tenant}`,
        )
      ).rows[0]?.['n'],
    );
    // PowerSync has copied the rows when a device sees them; wait for that first, then time a new device alone.
    const warm = await newDevice(await signIn(person.email));
    await warm.client.connect();
    await until(
      'the copy of PowerSync',
      async () => {
        const [row] = await warm.db.getAll<{ n: number }>('SELECT count(*) AS n FROM workspaces');
        return row?.n === expected ? true : undefined;
      },
      300_000,
    );
    const { client, db } = await newDevice(await signIn(person.email));
    const started = performance.now();
    await client.connect();
    await db.waitForFirstSync();
    const seconds = (performance.now() - started) / 1000;
    const [row] = await db.getAll<{ n: number }>('SELECT count(*) AS n FROM workspaces');
    expect(row?.n).toBe(expected);
    process.stdout.write(
      `SPIKE-01 initial sync: ${expected} workspaces in ${seconds.toFixed(1)} s\n`,
    );
    expect(seconds).toBeLessThan(60);
  });

  test('100 commands written offline are uploaded and applied', async () => {
    const person = await newPerson();
    const { client, db, remote } = await newDevice(await signIn(person.email));
    await client.connect();
    await db.waitForFirstSync();
    await client.disconnect();
    const written = performance.now();
    for (let n = 0; n < 100; n += 1) {
      await client.write(updateSettings, {
        group: 'general',
        patch: { theme: n % 2 === 0 ? 'dark' : 'light' },
      });
    }
    const perWrite = (performance.now() - written) / 100;
    const started = performance.now();
    await client.connect();
    await settled(client);
    const seconds = (performance.now() - started) / 1000;
    expect(remote.uploads.map(({ commands }) => commands.length)).toEqual([50, 50]);
    expect(await serverSettings(person.user)).toMatchObject({ theme: 'light' });
    process.stdout.write(
      `SPIKE-01 offline writes: ${perWrite.toFixed(1)} ms each; 100 uploaded and settled in ${seconds.toFixed(1)} s\n`,
    );
  });
});
