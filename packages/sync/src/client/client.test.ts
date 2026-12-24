// SPDX-License-Identifier: AGPL-3.0-only
// The sync client on PowerSync's real database, with the API played by the test (T0.5-07).
import {
  type CommandOutcome,
  createIdGenerator,
  deterministicId,
  updateSettings,
  type UploadRequest,
} from '@dawwen/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { openDevice, type TestDevice } from './test/device.js';
import { SyncClient } from './client.js';
import { createAuthenticator, createUploader, type SyncApi } from './connector.js';
import { decodeRow } from './codec.js';
import { createDeviceRepo } from './repo.js';
import { resolveId } from './remap.js';

const newId = createIdGenerator({
  now: Date.now,
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
});
const session = { tenantId: newId(), userId: newId() };
const deviceId = newId();
const settingsId = deterministicId(session.tenantId, 'user_settings', session.userId);
const clock = () => new Date();

class TooOld extends Error {
  readonly code = 'E_CLIENT_TOO_OLD';
}

let device: TestDevice;
let client: SyncClient;
let uploads: UploadRequest[];
let answer: (request: UploadRequest) => CommandOutcome[];
const applied = (request: UploadRequest): CommandOutcome[] =>
  request.commands.map(({ id }) => ({
    id,
    status: 'applied',
    error_code: null,
    root_command_id: null,
    root_error_code: null,
    id_remap: null,
  }));

const api: SyncApi = {
  token: () =>
    Promise.resolve({ token: 'x', expires_at: new Date(Date.now() + 600_000).toISOString() }),
  upload: (request) => {
    uploads.push(request);
    return Promise.resolve(answer(request));
  },
};

/** What PowerSync runs when it uploads, without a server of PowerSync. */
const upload = (onTooOld = vi.fn()) =>
  createUploader({ api, buildId: 'web-3', clock, onTooOld })({ database: device.db });

const settings = async () =>
  decodeRow(
    'user_settings',
    (await device.db.getAll<Record<string, unknown>>('SELECT * FROM user_settings'))[0] ?? {},
  );

const count = async (sql: string) => (await device.db.getAll<{ n: number }>(sql))[0]?.n ?? 0;

beforeEach(async () => {
  uploads = [];
  answer = applied;
  device = await openDevice();
  await device.db.writeTransaction((tx) =>
    createDeviceRepo(tx, { session, clock }).insert('user_settings', {
      id: settingsId,
      user_id: session.userId,
      locale: 'ar',
      timezone: 'Africa/Cairo',
    }),
  );
  // The row that the server sent is not the device's to upload.
  await (await device.db.getNextCrudTransaction())?.complete();
  client = new SyncClient({
    db: device.db,
    api,
    powerSyncUrl: 'http://localhost:8180',
    session,
    deviceId,
    buildId: 'web-3',
  });
});

afterEach(() => device.close());

describe('write(command)', () => {
  test('changes the local rows at once and queues the command for the upload', async () => {
    const id = await client.write(updateSettings, {
      group: 'general',
      patch: { theme: 'dark', locale: 'en' },
    });
    expect(await settings()).toMatchObject({ theme: 'dark', locale: 'en' });
    const queued = await device.db.getNextCrudTransaction();
    const command = queued?.crud.find(({ table }) => table === 'client_commands');
    expect(command?.id).toBe(id);
    expect(command?.opData).toMatchObject({
      name: 'settings.update',
      v: 1,
      client_seq: 1,
      device_id: deviceId,
      build_id: 'web-3',
    });
    expect(JSON.parse(String(command?.opData?.['args']))).toEqual({
      group: 'general',
      patch: { theme: 'dark', locale: 'en' },
    });
    // The local effect, for undo.
    const log = await device.db.getAll<{ entity_id: string; before: string; after: string }>(
      'SELECT * FROM local_action_log WHERE command_id = ?',
      [id],
    );
    expect(
      log.map(({ entity_id, before, after }): unknown[] => [
        entity_id,
        JSON.parse(before),
        JSON.parse(after),
      ]),
    ).toEqual([[settingsId, { locale: 'ar', theme: 'system' }, { locale: 'en', theme: 'dark' }]]);
    expect(client.status$.get().pending).toBeGreaterThanOrEqual(0);
  });

  test('status$ counts the command when write() returns, also while other changes of the status run', async () => {
    const counts: number[] = [];
    client.status$.subscribe(({ pending }) => counts.push(pending));
    for (let n = 1; n <= 5; n += 1) {
      await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
      expect(client.status$.get().pending).toBe(n);
    }
    // Never back to an older count.
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
  });

  test('a refused command changes nothing and queues nothing', async () => {
    await expect(
      client.write(updateSettings, { group: 'general', patch: { locale: 'xx' as 'en' } }),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
    expect(await settings()).toMatchObject({ locale: 'ar' });
  });

  test('client_seq counts up across commands and restarts', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    await client.write(updateSettings, { group: 'general', patch: { theme: 'light' } });
    await upload();
    await client.write(updateSettings, { group: 'general', patch: { theme: 'system' } });
    await upload();
    expect(uploads.flatMap(({ commands }) => commands.map(({ client_seq }) => client_seq))).toEqual(
      [1, 2, 3],
    );
  });
});

describe('the upload', () => {
  test('sends only the commands, in client_seq order, and empties the queue', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    await client.write(updateSettings, { group: 'general', patch: { numerals: 'arab' } });
    await upload();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.commands.map(({ name, args }) => [name, args])).toEqual([
      ['settings.update', { group: 'general', patch: { theme: 'dark' } }],
      ['settings.update', { group: 'general', patch: { numerals: 'arab' } }],
    ]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
  });

  test('sends at most 50 commands at a time, and never cuts a transaction', async () => {
    for (let n = 0; n < 120; n += 1) {
      await client.write(updateSettings, {
        group: 'general',
        patch: { theme: n % 2 === 0 ? 'dark' : 'light' },
      });
    }
    await upload();
    expect(uploads.map(({ commands }) => commands.length)).toEqual([50, 50, 20]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
  });

  test('[F0.5-AC12] an app that is too old keeps its queue and says so', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = () => {
      throw new TooOld();
    };
    const onTooOld = vi.fn();
    await expect(upload(onTooOld)).rejects.toBeInstanceOf(TooOld);
    expect(onTooOld).toHaveBeenCalledWith(true);
    expect(await count(`SELECT count(*) AS n FROM ps_crud`)).toBeGreaterThan(0);
  });

  test.each([
    ['E_UNKNOWN_COMMAND', null, 1],
    ['E_INVALID_ARGS', null, 1],
    ['E_DEPENDENCY_REJECTED', 'E_UNKNOWN_COMMAND', 1],
    ['E_NOT_FOUND', null, 0],
    ['E_DEPENDENCY_REJECTED', 'E_NOT_FOUND', 0],
  ] as const)(
    '[F0.5-AC12] a command refused with %s (root %s) is kept %i times for the next build',
    async (code, root, kept) => {
      const id = await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
      answer = (request) =>
        applied(request).map((outcome) => ({
          ...outcome,
          status: 'rejected',
          error_code: code,
          root_error_code: root,
          root_command_id: root ? newId() : null,
        }));
      await upload();
      expect(await count('SELECT count(*) AS n FROM local_rejected_commands')).toBe(kept);
      // Nothing left to undo: the server's row comes back with the next checkpoint.
      expect(
        await count(`SELECT count(*) AS n FROM local_action_log WHERE command_id = '${id}'`),
      ).toBe(0);
      expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
    },
  );

  test('[F0.5-AC12] a kept command is sent again by the next build, with a new id and its v', async () => {
    const id = await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = (request) =>
      applied(request).map((outcome) => ({
        ...outcome,
        status: 'rejected',
        error_code: 'E_UNKNOWN_COMMAND',
      }));
    await upload();
    // The same build would be refused again.
    expect(await client.replayRejected()).toBe(0);
    const updated = new SyncClient({
      db: device.db,
      api,
      powerSyncUrl: 'http://localhost:8180',
      session,
      deviceId,
      buildId: 'web-4',
    });
    expect(await updated.replayRejected()).toBe(1);
    answer = applied;
    await upload();
    const [again] = uploads.at(-1)?.commands ?? [];
    expect(again).toMatchObject({ name: 'settings.update', v: 1, build_id: 'web-3' });
    expect(again?.id).not.toBe(id);
    expect(await count('SELECT count(*) AS n FROM local_rejected_commands')).toBe(0);
  });

  test('[F0.5-AC12] more kept commands than one batch are sent again in batches of 50', async () => {
    for (let n = 0; n < 60; n += 1) {
      await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    }
    answer = (request) =>
      applied(request).map((outcome) => ({
        ...outcome,
        status: 'rejected',
        error_code: 'E_UNKNOWN_COMMAND',
      }));
    await upload();
    expect(await count('SELECT count(*) AS n FROM local_rejected_commands')).toBe(60);
    const updated = new SyncClient({
      db: device.db,
      api,
      powerSyncUrl: 'http://localhost:8180',
      session,
      deviceId,
      buildId: 'web-4',
    });
    expect(await updated.replayRejected()).toBe(60);
    uploads = [];
    answer = applied;
    await upload();
    expect(uploads.map(({ commands }) => commands.length)).toEqual([50, 10]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
    expect(await count('SELECT count(*) AS n FROM local_rejected_commands')).toBe(0);
  });

  test('a repeated answer keeps one row', async () => {
    const id = await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    const outcome: CommandOutcome = {
      id,
      status: 'rejected',
      error_code: 'E_INVALID_ARGS',
      root_command_id: null,
      root_error_code: null,
      id_remap: null,
    };
    const { settleOutcomes } = await import('./connector.js');
    const command = (await device.db.getNextCrudTransaction())?.crud.find(
      ({ table }) => table === 'client_commands',
    );
    const envelope = {
      id,
      name: 'settings.update',
      v: 1,
      args: {},
      client_seq: Number(command?.opData?.['client_seq']),
      issued_at: new Date().toISOString(),
      device_id: deviceId,
      build_id: 'web-3',
    };
    for (let n = 0; n < 2; n += 1) {
      await device.db.writeTransaction((tx) =>
        settleOutcomes(tx, [envelope], [outcome], { buildId: 'web-3', now: new Date() }),
      );
    }
    expect(await count('SELECT count(*) AS n FROM local_rejected_commands')).toBe(1);
  });
});

describe('id remap (§3.4 rule 11)', () => {
  test('the server kept its own row: the device moves its row and what names it to the server id', async () => {
    const local = newId();
    const server = newId();
    await device.db.writeTransaction((tx) =>
      createDeviceRepo(tx, { session, clock }).insert('workspaces', {
        id: local,
        name: 'محل النور',
        kind: 'business',
        sort_key: 'a0',
      }),
    );
    await device.db.execute(
      `INSERT INTO local_action_log (id, command_id, seq, command, entity_type, entity_id, after, at)
       VALUES ('c:1', 'c', 1, 'workspaces.create', 'workspaces', ?, '{}', '2026-12-24T00:00:00.000Z')`,
      [local],
    );
    const id = await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = (request) =>
      applied(request).map((outcome) => ({
        ...outcome,
        id,
        status: 'reconciled',
        id_remap: { [local]: server },
      }));
    await upload();
    const ids = await device.db.getAll<{ id: string }>('SELECT id FROM workspaces');
    expect(ids.map((row) => row.id)).toEqual([server]);
    expect(await device.db.readTransaction((tx) => resolveId(tx, local))).toBe(server);
    expect(await device.db.readTransaction((tx) => resolveId(tx, server))).toBe(server);
    const log = await device.db.getAll<{ entity_id: string }>(
      'SELECT entity_id FROM local_action_log WHERE id = ?',
      ['c:1'],
    );
    expect(log).toEqual([{ entity_id: server }]);
  });
});

describe('connect()', () => {
  test.each([
    [undefined, 'http'],
    ['http', 'http'],
    ['web-socket', 'web-socket'],
  ] as const)('with the transport %s streams over %s', async (transport, method) => {
    const connect = vi.spyOn(device.db, 'connect').mockResolvedValue(undefined);
    const options = { db: device.db, api, powerSyncUrl: 'http://localhost:8180', session };
    await new SyncClient({
      ...options,
      deviceId,
      buildId: 'web-3',
      ...(transport && { transport }),
    }).connect();
    expect(connect).toHaveBeenCalledWith(
      expect.objectContaining({
        powerSyncEndpoint: 'http://localhost:8180',
        connectionMethod: method,
      }),
    );
  });
});

describe('syncNow() (T0.5-10)', () => {
  test('connects again at once, which also uploads what waits', async () => {
    const connect = vi.spyOn(device.db, 'connect').mockResolvedValue(undefined);
    await client.connect();
    await client.syncNow();
    expect(connect).toHaveBeenCalledTimes(2);
  });

  test('does nothing before connect() and after disconnect()', async () => {
    const connect = vi.spyOn(device.db, 'connect').mockResolvedValue(undefined);
    vi.spyOn(device.db, 'disconnect').mockResolvedValue(undefined);
    await client.syncNow();
    expect(connect).not.toHaveBeenCalled();
    await client.connect();
    await client.disconnect();
    await client.syncNow();
    expect(connect).toHaveBeenCalledTimes(1);
  });
});

describe('status$ (T0.5-10)', () => {
  /** PowerSync reports a new status, as its stream would. */
  const report = (status: { connected: boolean; uploadError?: Error; downloadError?: Error }) => {
    const current = {
      connected: status.connected,
      connecting: false,
      hasSynced: true,
      lastSyncedAt: new Date('2026-12-24T08:30:00.000Z'),
      dataFlowStatus: {
        uploading: false,
        downloading: false,
        uploadError: status.uploadError,
        downloadError: status.downloadError,
      },
    };
    Object.defineProperty(device.db, 'currentStatus', { value: current, configurable: true });
    // `BaseObserver`'s, which the Node SDK's types leave out.
    const observer = device.db as unknown as {
      iterateListeners: (
        each: (listener: { statusChanged?: (status: never) => void }) => void,
      ) => void;
    };
    observer.iterateListeners((listener) => listener.statusChanged?.(current as never));
  };
  const next = () =>
    new Promise<ReturnType<typeof client.status$.get>>((resolve) => {
      const stop = client.status$.subscribe((state) => {
        stop();
        resolve(state);
      });
    });

  test('says when the last upload or download failed, and when it works again', async () => {
    let state = next();
    report({ connected: true, uploadError: new Error('502') });
    expect(await state).toMatchObject({
      connected: true,
      uploadFailed: true,
      downloadFailed: false,
      lastSyncedAt: '2026-12-24T08:30:00.000Z',
    });
    state = next();
    report({ connected: false, downloadError: new Error('offline') });
    expect(await state).toMatchObject({ uploadFailed: false, downloadFailed: true });
    state = next();
    report({ connected: true });
    expect(await state).toMatchObject({ uploadFailed: false, downloadFailed: false });
  });

  test('[F0.5-AC12] counts the commands kept for the next build', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = (request) =>
      applied(request).map((outcome) => ({
        ...outcome,
        status: 'rejected',
        error_code: 'E_UNKNOWN_COMMAND',
      }));
    await upload();
    const state = next();
    report({ connected: true });
    expect(await state).toMatchObject({ kept: 1, pending: 0 });
  });
});

describe('the token for PowerSync', () => {
  test('is fetched once while it is valid, and again after PowerSync refused it', async () => {
    const token = vi.fn(api.token);
    const authenticator = createAuthenticator({ ...api, token }, { clock, onTooOld: vi.fn() });
    await authenticator.resolveCredentials();
    await authenticator.resolveCredentials();
    expect(token).toHaveBeenCalledTimes(1);
    authenticator.invalidateCredentials();
    await authenticator.resolveCredentials();
    expect(token).toHaveBeenCalledTimes(2);
  });

  test('is fetched again shortly before it expires', async () => {
    const token = vi.fn(() =>
      Promise.resolve({ token: 'x', expires_at: new Date(Date.now() + 30_000).toISOString() }),
    );
    const authenticator = createAuthenticator({ ...api, token }, { clock, onTooOld: vi.fn() });
    await authenticator.resolveCredentials();
    await authenticator.resolveCredentials();
    expect(token).toHaveBeenCalledTimes(2);
  });

  test('[F0.5-AC12] an app that is too old gets no stream and says so', async () => {
    const onTooOld = vi.fn();
    const authenticator = createAuthenticator(
      { ...api, token: () => Promise.reject(new TooOld()) },
      { clock, onTooOld },
    );
    await expect(authenticator.resolveCredentials()).rejects.toBeInstanceOf(TooOld);
    expect(onTooOld).toHaveBeenCalledWith(true);
  });
});
