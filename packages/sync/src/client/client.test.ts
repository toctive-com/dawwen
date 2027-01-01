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
import { createAuthenticator, createUploader, settleOutcomes, type SyncApi } from './connector.js';
import { decodeRow } from './codec.js';
import { readDeviceValue } from './device-values.js';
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
const upload = (onTooOld = vi.fn(), buildId = 'web-3') =>
  createUploader({ api, buildId, clock, newId, onTooOld })({ database: device.db });

interface Kept {
  id: string;
  code: string;
  client_seq: number;
  rejected_build: string;
  args: string;
}
const kept = () =>
  device.db.getAll<Kept>(
    'SELECT id, code, client_seq, rejected_build, args FROM local_rejected_commands ORDER BY client_seq',
  );
const tooOld = () => {
  throw new TooOld();
};
/** The themes of the commands that the server received, in order. */
const sentThemes = () =>
  uploads.flatMap(({ commands }) =>
    commands.map(({ args }) => (args as { patch: { theme?: string } }).patch.theme),
  );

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
  client = new SyncClient(clientOptions());
});

const clientOptions = () => ({
  db: device.db,
  api,
  powerSyncUrl: 'http://localhost:8180',
  session,
  deviceId,
  buildId: 'web-3',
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

  test('pendingCommands() reads the queue from the database, before status$ has counted it', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    // Another client on the same database: its status$ has not refreshed yet.
    const fresh = new SyncClient(clientOptions());
    expect(fresh.status$.get().pending).toBe(0);
    expect(await fresh.pendingCommands()).toBe(1);
    await upload();
    expect(await fresh.pendingCommands()).toBe(0);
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

describe('setDeviceValue', () => {
  test('[F4.1] stores the active scope on this device only: nothing is queued for the server', async () => {
    await client.setDeviceValue('active_scope', { kind: 'portfolio' });
    expect(await readDeviceValue(device.db, 'active_scope')).toEqual({ kind: 'portfolio' });
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
    expect(client.status$.get().pending).toBe(0);
  });

  test('[T0.9-02] keeps the zone this device was last settled in on this device only', async () => {
    expect(await readDeviceValue(device.db, 'seen_zone')).toBeNull();
    await client.setDeviceValue('seen_zone', 'Asia/Dubai');
    expect(await readDeviceValue(device.db, 'seen_zone')).toBe('Asia/Dubai');
    await client.setDeviceValue('seen_zone', 'Africa/Cairo');
    expect(await readDeviceValue(device.db, 'seen_zone')).toBe('Africa/Cairo');
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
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

  test('[F0.5-AC12] a 426 moves the batch to the kept commands at once, and says so', async () => {
    const id = await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    await client.write(updateSettings, { group: 'general', patch: { theme: 'light' } });
    answer = tooOld;
    const onTooOld = vi.fn();
    // Nothing for PowerSync to try again: the queue is empty.
    await upload(onTooOld);
    expect(onTooOld).toHaveBeenCalledWith(true);
    expect(uploads).toHaveLength(1);
    expect(await kept()).toMatchObject([
      { id, code: 'E_CLIENT_TOO_OLD', client_seq: 1, rejected_build: 'web-3' },
      { code: 'E_CLIENT_TOO_OLD', client_seq: 2, rejected_build: 'web-3' },
    ]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
    expect(await count('SELECT count(*) AS n FROM local_action_log')).toBe(0);
  });

  test('[F0.5-AC12] after a 426, later commands follow the kept ones without being sent, also when the server would take them', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = tooOld;
    await upload();
    answer = applied;
    await client.write(updateSettings, { group: 'general', patch: { theme: 'light' } });
    await upload();
    expect(uploads).toHaveLength(1);
    // Held for the build that was refused, under the same code: the server has no outcome of either.
    expect(
      (await kept()).map(({ code, client_seq, rejected_build }) => [
        code,
        client_seq,
        rejected_build,
      ]),
    ).toEqual([
      ['E_CLIENT_TOO_OLD', 1, 'web-3'],
      ['E_CLIENT_TOO_OLD', 2, 'web-3'],
    ]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
    // The same build would be refused again.
    expect(await client.replayRejected()).toBe(0);
  });

  test('[F0.5-AC12] the next build sends what a 426 kept, in its order, under the same ids, and nothing is lost', async () => {
    const ids: string[] = [];
    for (const theme of ['dark', 'light'] as const) {
      ids.push(await client.write(updateSettings, { group: 'general', patch: { theme } }));
    }
    answer = tooOld;
    await upload();
    ids.push(await client.write(updateSettings, { group: 'general', patch: { theme: 'system' } }));
    await upload();
    const updated = new SyncClient({ ...clientOptions(), buildId: 'web-4' });
    expect(await updated.replayRejected()).toBe(3);
    uploads = [];
    answer = applied;
    await upload(vi.fn(), 'web-4');
    expect(sentThemes()).toEqual(['dark', 'light', 'system']);
    // The server never ran them; a command whose answer was lost before the 426 gets its stored outcome (rule 10).
    expect(uploads[0]?.commands.map(({ id }) => id)).toEqual(ids);
    expect(uploads[0]?.commands.map(({ build_id }) => build_id)).toEqual([
      'web-3',
      'web-3',
      'web-3',
    ]);
    expect(await kept()).toEqual([]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
  });

  test('[F0.5-AC12] a new build that starts with commands in the queue sends the kept ones first', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = tooOld;
    await upload();
    // Written by the old build after the 426, and not uploaded before the update.
    await client.write(updateSettings, { group: 'general', patch: { theme: 'light' } });
    const updated = new SyncClient({ ...clientOptions(), buildId: 'web-4' });
    // A command in the queue can need a kept one: the uploader sends them together.
    expect(await updated.replayRejected()).toBe(0);
    answer = applied;
    await upload(vi.fn(), 'web-4');
    expect(sentThemes()).toEqual(['dark', 'dark', 'light']);
    expect(uploads.at(-1)?.commands.map(({ client_seq }) => client_seq)).toEqual([3, 4]);
    expect(await kept()).toEqual([]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
  });

  test('[F0.5-AC12] held commands are never dropped and never overtaken, also when their root is 31 days old', async () => {
    const now = Date.now();
    const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString();
    const keep = (id: string, seq: number, at: string) =>
      device.db.execute(
        `INSERT INTO local_rejected_commands
           (id, name, v, args, client_seq, issued_at, device_id, build_id, code, rejected_at, rejected_build)
         VALUES (?, 'settings.update', 1, ?, ?, ?, ?, 'web-3', 'E_CLIENT_TOO_OLD', ?, 'web-3')`,
        [id, JSON.stringify({ group: 'general', patch: { theme: 'dark' } }), seq, at, deviceId, at],
      );
    await keep('root', 1, daysAgo(31));
    const held = ['held-1', 'held-2', 'held-3', 'held-4', 'held-5'];
    for (const [n, id] of held.entries()) await keep(id, 2 + n, daysAgo(5));
    await device.db.execute("INSERT INTO local_counters (id, value) VALUES ('client_seq', 6)");
    // The old build still holds a new edit behind them, without sending it.
    const later = await client.write(updateSettings, {
      group: 'general',
      patch: { theme: 'light' },
    });
    await upload();
    expect(uploads).toEqual([]);
    expect(await client.replayRejected()).toBe(0);
    // The update sends them all, oldest first, under their ids.
    const updated = new SyncClient({ ...clientOptions(), buildId: 'web-4' });
    expect(await updated.replayRejected()).toBe(7);
    await upload(vi.fn(), 'web-4');
    expect(uploads.flatMap(({ commands }) => commands.map(({ id }) => id))).toEqual([
      'root',
      ...held,
      later,
    ]);
    expect(await kept()).toEqual([]);
  });

  test('[F0.5-AC12] status$ knows that changes are held for an update, so the notice comes once', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = tooOld;
    await upload();
    await client.write(updateSettings, { group: 'general', patch: { theme: 'light' } });
    await upload();
    await client.replayRejected();
    expect(client.status$.get()).toMatchObject({ kept: 2, pending: 0, heldForUpdate: true });
  });

  test('[F0.5-AC12] a 426 in the middle of a long replay keeps the rest, and the parts before keep their outcomes', async () => {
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
    const updated = new SyncClient({ ...clientOptions(), buildId: 'web-4' });
    expect(await updated.replayRejected()).toBe(60);
    uploads = [];
    // The server takes the first 50, then refuses the build.
    answer = (request) => (uploads.length === 1 ? applied(request) : tooOld());
    await upload(vi.fn(), 'web-4');
    expect(uploads.map(({ commands }) => commands.length)).toEqual([50, 10]);
    const rows = await kept();
    expect(rows).toHaveLength(10);
    expect(new Set(rows.map(({ code, rejected_build }) => `${code} ${rejected_build}`))).toEqual(
      new Set(['E_CLIENT_TOO_OLD web-4']),
    );
    expect(rows.map(({ id }) => id)).toEqual(uploads[1]?.commands.map(({ id }) => id));
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
  });

  test('[F0.5-AC12] a failed move leaves the batch in the queue and keeps nothing', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = tooOld;
    const store = device.db.writeTransaction.bind(device.db);
    vi.spyOn(device.db, 'writeTransaction').mockImplementationOnce((callback) =>
      store(async (tx) => {
        await callback(tx);
        throw new Error('disk full');
      }),
    );
    await expect(upload()).rejects.toThrow('disk full');
    expect(await kept()).toEqual([]);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBeGreaterThan(0);
    // The next try moves it.
    await upload();
    expect(await kept()).toHaveLength(1);
    expect(await count('SELECT count(*) AS n FROM ps_crud')).toBe(0);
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

  test('a command kept after the remap of an earlier upload names the server id', async () => {
    const local = newId();
    const server = newId();
    await device.db.execute('INSERT INTO local_id_remap (id, server_id, at) VALUES (?, ?, ?)', [
      local,
      server,
      new Date().toISOString(),
    ]);
    const pin = {
      id: newId(),
      name: 'workspaces.pin',
      v: 1,
      args: { id: local },
      client_seq: 1,
      issued_at: new Date().toISOString(),
      device_id: deviceId,
      build_id: 'web-3',
    };
    await device.db.writeTransaction((tx) =>
      settleOutcomes(
        tx,
        [pin],
        [
          {
            id: pin.id,
            status: 'rejected',
            error_code: 'E_UNKNOWN_COMMAND',
            root_command_id: null,
            root_error_code: null,
            id_remap: null,
          },
        ],
        { buildId: 'web-3', now: new Date() },
      ),
    );
    const kept = await device.db.getAll<{ args: string }>(
      'SELECT args FROM local_rejected_commands',
    );
    expect(kept.map(({ args }) => JSON.parse(args) as unknown)).toEqual([{ id: server }]);
  });

  test('a command of the same batch that the device keeps names the server id, whatever the order of the outcomes', async () => {
    const local = newId();
    const server = newId();
    const envelope = (name: string, args: Record<string, string>, client_seq: number) => ({
      id: newId(),
      name,
      v: 1,
      args,
      client_seq,
      issued_at: new Date().toISOString(),
      device_id: deviceId,
      build_id: 'web-3',
    });
    const create = envelope('workspaces.create', { id: local, name: 'مورّدين' }, 1);
    const pin = envelope('workspaces.pin', { id: local }, 2);
    const outcome = { error_code: null, root_command_id: null, root_error_code: null };
    await device.db.writeTransaction((tx) =>
      settleOutcomes(
        tx,
        [create, pin],
        [
          { ...outcome, id: create.id, status: 'reconciled', id_remap: { [local]: server } },
          {
            ...outcome,
            id: pin.id,
            status: 'rejected',
            error_code: 'E_UNKNOWN_COMMAND',
            id_remap: null,
          },
        ],
        { buildId: 'web-3', now: new Date() },
      ),
    );
    const kept = await device.db.getAll<{ args: string }>(
      'SELECT args FROM local_rejected_commands',
    );
    expect(kept.map(({ args }) => JSON.parse(args) as unknown)).toEqual([{ id: server }]);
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

  test('[F0.5-AC12] counts what a 426 kept as waiting for an update, not as pending', async () => {
    await client.write(updateSettings, { group: 'general', patch: { theme: 'dark' } });
    answer = tooOld;
    await upload();
    const state = next();
    report({ connected: true });
    expect(await state).toMatchObject({ kept: 1, pending: 0 });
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
