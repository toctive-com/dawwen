// SPDX-License-Identifier: AGPL-3.0-only
// Devices sync end to end (T0.5-07, SPIKE-01 on this computer): the API of this checkout listens on a port, Postgres and
// PowerSync run from infra/compose, and each device is PowerSync's Node SDK with `@dawwen/sync/client`, the same code
// and SQLite core as the apps. Needs Docker. SPIKE_ROWS=50000 measures the initial sync of the spike (docs/spikes/SPIKE-01.md).
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createIdGenerator, updateSettings, type UploadRequest } from '@dawwen/core';
import { createAuthDatabase, createDatabase, migrate, schema } from '@dawwen/db';
import { createMemoryMailer } from '@dawwen/notify';
import { APP_SCHEMA, SyncClient, type SyncApi } from '@dawwen/sync/client';
import { testId } from '@dawwen/testing';
import { type PowerSyncStack, startPowerSyncStack } from '@dawwen/testing/powersync';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PowerSyncDatabase } from '@powersync/node';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createApp } from '../app.js';
import { createTokenKeys, generateSigningKeys, type TokenKeys } from '../auth/keys.js';
import type { SessionTokens } from '../auth/sessions.js';
import { addUser } from '../auth/testing/stack.js';

const A = { tenant: testId(601), user: testId(602), email: 'sync-a@example.com' };
const B = { tenant: testId(701), user: testId(702), email: 'sync-b@example.com' };
const BUILD = 'web-7';
const ROWS = Number(process.env['SPIKE_ROWS'] ?? 2000);

const newId = createIdGenerator({
  now: Date.now,
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
});

let stack: PowerSyncStack;
let app: NestFastifyApplication;
let api = '';
const connect = (url: string) => drizzle(url);
let owner: ReturnType<typeof connect>;
let keys: TokenKeys;
const mailer = createMemoryMailer();
const scratch = mkdtempSync(join(tmpdir(), 'dawwen-devices-'));
const devices: { client: SyncClient; db: PowerSyncDatabase }[] = [];

/** A port that is free now, for the API, so PowerSync can be told where its keys are before the API starts. */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

async function until<T>(
  what: string,
  probe: () => Promise<T | undefined>,
  ms = 30_000,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(100);
  }
}

let addresses = 0;
const newIp = () => `203.0.113.${(addresses = (addresses % 250) + 1)}`;

/** Signs in with the emailed link, as the app does, from an address of its own (the limits count per address). */
async function signIn(email: string): Promise<SessionTokens> {
  const remoteAddress = newIp();
  const asked = await app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link',
    payload: { email },
    remoteAddress,
  });
  const { nonce } = asked.json<{ nonce: string }>();
  const text = mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
  const token = /#t=([\w-]{43})/.exec(text)?.[1] ?? '';
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/magic-link/verify',
    payload: { token, nonce, device: { platform: 'web', form_factor: 'web', locale: 'en' } },
    remoteAddress,
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<SessionTokens>();
}

/** The routes of sync over HTTP, as `@dawwen/api-client` sends them. */
function apiOf(session: SessionTokens, build = BUILD): SyncApi & { uploads: UploadRequest[] } {
  const uploads: UploadRequest[] = [];
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await fetch(`${api}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${session.access_token}`,
        'x-dawwen-build': build,
        'content-type': 'application/json',
      },
    });
    const body = (await response.json()) as T & { code?: string };
    if (!response.ok) throw Object.assign(new Error(body.code), { code: body.code });
    return body;
  };
  return {
    uploads,
    token: () => call('/v1/sync/token'),
    upload: async (request) => {
      uploads.push(request);
      return (
        await call<{ outcomes: never }>('/v1/sync/upload', {
          method: 'POST',
          body: JSON.stringify(request),
        })
      ).outcomes;
    },
  };
}

/** A device of the user of `session` with its own database. */
async function newDevice(session: SessionTokens, build = BUILD, api?: SyncApi) {
  const db = new PowerSyncDatabase({
    schema: APP_SCHEMA,
    database: {
      dbFilename: `${newId()}.sqlite`,
      dbLocation: scratch,
      implementation: { type: 'node:sqlite' },
    },
  });
  await db.init();
  const remote = apiOf(session, build);
  const client = new SyncClient({
    db,
    api: api ?? remote,
    powerSyncUrl: stack.powerSyncUrl,
    session: { tenantId: session.tenant_id, userId: session.user_id },
    deviceId: session.device_id,
    buildId: build,
  });
  devices.push({ client, db });
  return { client, db, remote };
}

let people = 0;
/** A user of their own in tenant A, so the settings and limits of one test stay out of the next. */
async function newPerson(): Promise<{ user: string; email: string }> {
  people += 1;
  const person = { user: testId(6100 + people), email: `sync-${people}@example.com` };
  await addUser(owner, A.tenant, person.user, person.email);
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
    await owner.select().from(schema.user_settings).where(eq(schema.user_settings.user_id, user))
  )[0];

/** Waits until the device has uploaded everything and holds the server's rows. */
const settled = (client: SyncClient) =>
  until('the device to settle', async () => {
    const state = client.status$.get();
    const [queued] = await client.db.getAll<{ n: number }>('SELECT count(*) AS n FROM ps_crud');
    return state.connected &&
      state.hasSynced &&
      queued?.n === 0 &&
      !client.db.currentStatus.dataFlowStatus.uploading
      ? true
      : undefined;
  });

beforeAll(async () => {
  const port = await freePort();
  stack = startPowerSyncStack({ project: 'dawwen-sync-client-test', jwksPort: port });
  await migrate(stack.ownerUrl);
  owner = connect(stack.ownerUrl);
  for (const { tenant, user, email } of [A, B]) {
    await owner.insert(schema.tenants).values({ id: tenant, name: 'x' });
    await addUser(owner, tenant, user, email);
  }
  // Rows of another tenant, which must never reach A's devices (F0.5 AC 5).
  await owner.insert(schema.workspaces).values({
    id: newId(),
    tenant_id: B.tenant,
    name: 'ورشة النجارة',
    kind: 'business',
    sort_key: 'a0',
    created_by: { kind: 'system' },
  });
  keys = await createTokenKeys(await generateSigningKeys());
  app = await createApp({
    auth: {
      keys,
      mailer,
      clock: () => new Date(),
      db: createAuthDatabase(stack.authUrl, { max: 4, onError: () => undefined }),
      webOrigin: 'http://localhost:8081',
      hashKey: crypto.getRandomValues(new Uint8Array(32)),
    },
    database: createDatabase(stack.appUrl, { max: 4, onError: () => undefined }),
    oldestBuilds: { web: 5 },
  });
  // On every interface: PowerSync reaches the keys through the gateway of Docker's network.
  await app.listen(port, '0.0.0.0');
  api = `http://127.0.0.1:${port}`;
  stack.startPowerSync();
}, 600_000);

afterAll(async () => {
  for (const { client } of devices) await client.close().catch(() => undefined);
  await app?.close();
  await owner?.$client.end();
  stack?.stop();
  rmSync(scratch, { recursive: true, force: true });
}, 120_000);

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
    const [log] = await owner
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
      powerSyncUrl: stack.powerSyncUrl,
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
        await owner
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
      powerSyncUrl: stack.powerSyncUrl,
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
      fetch(`${stack.powerSyncUrl}/sync/stream`, {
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
      const response = await stream(await keys.sign('api', claims, new Date()));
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
    await owner.execute(sql`
      INSERT INTO workspaces (id, tenant_id, name, kind, sort_key, created_by)
      SELECT gen_random_uuid(), ${A.tenant}, 'مساحة ' || n, 'business', 'a' || n, '{"kind":"system"}'
        FROM generate_series(1, ${ROWS}) AS n`);
    const expected = Number(
      (await owner.execute(sql`SELECT count(*) AS n FROM workspaces WHERE tenant_id = ${A.tenant}`))
        .rows[0]?.['n'],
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
