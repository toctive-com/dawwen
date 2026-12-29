// SPDX-License-Identifier: AGPL-3.0-only
// Devices that sync end to end, for the integration tests of sync (SPIKE-01, T0.5-07, T0.5-09): the API of this checkout
// listens on a port, Postgres and PowerSync run from infra/compose, and each device is PowerSync's Node SDK with
// `@dawwen/sync/client`, the same code and SQLite core as the apps. Needs Docker.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { type AnyCommand, createIdGenerator, type UploadRequest } from '@dawwen/core';
import { createAuthDatabase, createDatabase, createJobSender, migrate } from '@dawwen/db';
import { createMemoryMailer } from '@dawwen/notify';
import { APP_SCHEMA, SyncClient, type SyncApi } from '@dawwen/sync/client';
import { type PowerSyncStack, startPowerSyncStack } from '@dawwen/testing/powersync';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PowerSyncDatabase } from '@powersync/node';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { expect } from 'vitest';
import type { AppOptions } from '../../app.module.js';
import { createApp } from '../../app.js';
import { createTokenKeys, generateSigningKeys, type TokenKeys } from '../../auth/keys.js';
import type { SessionTokens } from '../../auth/sessions.js';

/** The build of the devices unless a test says otherwise; the stacks accept it. */
export const BUILD = 'web-7';

export const newId = createIdGenerator({
  now: Date.now,
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
});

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

/** Polls `probe` until it returns a value. */
export async function until<T>(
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

/** Waits until the device has uploaded everything and holds the server's rows. */
export const settled = (client: SyncClient, ms?: number) =>
  until(
    'the device to settle',
    async () => {
      const state = client.status$.get();
      const [queued] = await client.db.getAll<{ n: number }>('SELECT count(*) AS n FROM ps_crud');
      return state.connected &&
        state.hasSynced &&
        queued?.n === 0 &&
        !client.db.currentStatus.dataFlowStatus.uploading
        ? true
        : undefined;
    },
    ms,
  );

/** The routes of sync over HTTP as `@dawwen/api-client` sends them, with every upload it sent. */
export type RecordingApi = SyncApi & { uploads: UploadRequest[] };

export interface Device {
  client: SyncClient;
  db: PowerSyncDatabase;
  /** The API of the device; `uploads` stays empty when the test gave its own. */
  remote: RecordingApi;
  /** Its database file, to open it again as the same device after a crash. */
  file: string;
}

export interface DeviceStack {
  stack: PowerSyncStack;
  app: NestFastifyApplication;
  /** `dawwen_owner`, past the tenant policies. */
  owner: NodePgDatabase;
  keys: TokenKeys;
  /** Signs in with the emailed link, as the app does: every call is a device of its own. */
  signIn: (email: string) => Promise<SessionTokens>;
  apiOf: (session: SessionTokens, build?: string) => RecordingApi;
  /** A device of the user of `session`. With `file`, the database that an earlier device of the session left. */
  newDevice: (
    session: SessionTokens,
    options?: { build?: string | undefined; api?: SyncApi | undefined; file?: string },
  ) => Promise<Device>;
  close: () => Promise<void>;
}

/**
 * Starts Postgres, migrates it, runs `seed` as the owner, then the API on a free port and PowerSync. `project` names the
 * Compose project: one per test file.
 */
export async function startDeviceStack({
  project,
  seed,
  commands,
  oldestBuilds = {},
}: {
  project: string;
  seed: (owner: NodePgDatabase) => Promise<void>;
  commands?: readonly AnyCommand[];
  oldestBuilds?: AppOptions['oldestBuilds'];
}): Promise<DeviceStack> {
  const port = await freePort();
  const stack = startPowerSyncStack({ project, jwksPort: port });
  const scratch = mkdtempSync(join(tmpdir(), `${project}-devices-`));
  const mailer = createMemoryMailer();
  const devices: Device[] = [];
  let app: NestFastifyApplication | undefined;
  let owner: ReturnType<typeof drizzle<Record<string, never>>> | undefined;
  const close = async () => {
    for (const { client } of devices) await client.close().catch(() => undefined);
    await app?.close();
    await owner?.$client.end();
    stack.stop();
    rmSync(scratch, { recursive: true, force: true });
  };
  try {
    await migrate(stack.ownerUrl);
    owner = drizzle(stack.ownerUrl);
    await seed(owner);
    const keys = await createTokenKeys(await generateSigningKeys());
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
      jobs: await createJobSender({ connectionString: stack.appUrl, onError: () => undefined }),
      oldestBuilds,
      commands,
    });
    // On every interface: PowerSync reaches the keys through the gateway of Docker's network.
    await app.listen(port, '0.0.0.0');
    const api = `http://127.0.0.1:${port}`;
    stack.startPowerSync();
    const listening = app;

    let addresses = 0;
    const newIp = () => `203.0.113.${(addresses = (addresses % 250) + 1)}`;
    const signIn = async (email: string): Promise<SessionTokens> => {
      // From an address of its own: the limits of sign-in count per address.
      const remoteAddress = newIp();
      const asked = await listening.inject({
        method: 'POST',
        url: '/v1/auth/magic-link',
        payload: { email },
        remoteAddress,
      });
      const { nonce } = asked.json<{ nonce: string }>();
      const text = mailer.sent.findLast(({ to }) => to === email)?.text ?? '';
      const token = /#t=([\w-]{43})/.exec(text)?.[1] ?? '';
      const response = await listening.inject({
        method: 'POST',
        url: '/v1/auth/magic-link/verify',
        payload: { token, nonce, device: { platform: 'web', form_factor: 'web', locale: 'en' } },
        remoteAddress,
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<SessionTokens>();
    };

    const apiOf = (session: SessionTokens, build = BUILD): RecordingApi => {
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
    };

    const newDevice: DeviceStack['newDevice'] = async (session, options = {}) => {
      const build = options.build ?? BUILD;
      const file = options.file ?? `${newId()}.sqlite`;
      const db = new PowerSyncDatabase({
        schema: APP_SCHEMA,
        database: {
          dbFilename: file,
          dbLocation: scratch,
          implementation: { type: 'node:sqlite' },
        },
      });
      await db.init();
      const remote = apiOf(session, build);
      const client = new SyncClient({
        db,
        api: options.api ?? remote,
        powerSyncUrl: stack.powerSyncUrl,
        session: { tenantId: session.tenant_id, userId: session.user_id },
        deviceId: session.device_id,
        buildId: build,
      });
      const device = { client, db, remote, file };
      devices.push(device);
      return device;
    };

    return { stack, app, owner, keys, signIn, apiOf, newDevice, close };
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
}
