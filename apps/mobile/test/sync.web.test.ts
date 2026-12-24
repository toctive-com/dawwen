// SPDX-License-Identifier: AGPL-3.0-only
// The browser's and the desktop's half of starting sync. The other tests run the half for phones, which has none yet.
import { SyncClient } from '@dawwen/sync/client';
import { PowerSyncDatabase } from '@powersync/web';
import { isTauri } from '@tauri-apps/api/core';
import type { SessionManager } from '../src/auth/session';
import { channelOf } from '../src/sync/channel.ts';
import { chooseStorage, keepStorage, openDatabase } from '../src/sync/database.ts';
import { startSync } from '../src/sync/start.ts';

jest.mock(
  '@powersync/web',
  () => ({
    PowerSyncDatabase: jest.fn(),
    WASQLiteVFS: { SimpleOpfsVFS: 'SimpleOpfsVFS', IDBBatchAtomicVFS: 'IDBBatchAtomicVFS' },
  }),
  { virtual: true },
);
jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false) }));
jest.mock('@dawwen/sync/client', () => ({ APP_SCHEMA: 'schema', SyncClient: jest.fn() }));
jest.mock('../src/sync/database', () => jest.requireActual<object>('../src/sync/database.ts'));
jest.mock('../src/sync/channel', () => jest.requireActual<object>('../src/sync/channel.ts'));

const USER = '00000000-0000-4000-8000-000000000001';
const FILE = `dawwen-${USER}.db`;

interface Browser {
  /** The names `indexedDB.databases()` lists; `undefined` for a browser without that function. */
  databases?: string[];
  /** Whether `navigator.storage.getDirectory()` works (no OPFS, or a private window, when false). */
  opfs?: boolean;
  persisted?: boolean;
  grants?: boolean;
}

const persist = jest.fn<Promise<boolean>, []>();

/** Replaces the parts of the browser that the storage choice reads, until `restore`. */
function browser({ databases, opfs = true, persisted = false, grants = true }: Browser) {
  const replaced: [object, string, PropertyDescriptor | undefined][] = [];
  const define = (target: object, key: string, value: unknown) => {
    replaced.push([target, key, Object.getOwnPropertyDescriptor(target, key)]);
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
  };
  persist.mockReset().mockResolvedValue(grants);
  const stored = new Map<string, string>();
  define(globalThis, 'localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
  define(globalThis, 'Worker', class {});
  define(globalThis, 'FileSystemFileHandle', class {});
  define(globalThis, 'indexedDB', {
    databases:
      databases && (() => Promise.resolve(databases.map((name) => ({ name, version: 1 })))),
  });
  define(globalThis.navigator, 'storage', {
    getDirectory: () =>
      opfs ? Promise.resolve({}) : Promise.reject(new DOMException('No', 'SecurityError')),
    persisted: () => Promise.resolve(persisted),
    persist,
  });
  return () => {
    for (const [target, key, descriptor] of replaced.reverse()) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else Reflect.deleteProperty(target, key);
    }
  };
}

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  restore = undefined;
  jest.mocked(PowerSyncDatabase).mockClear();
});

test('a browser builds for the web channel, the desktop app for its own', () => {
  expect(channelOf()).toBe('web');
  jest.mocked(isTauri).mockReturnValueOnce(true);
  expect(channelOf()).toBe('desktop');
});

test('[T0.5-13] a new database goes to OPFS, with the worker that the build copied, one file per user', async () => {
  restore = browser({ databases: [] });
  await openDatabase(USER);
  expect(PowerSyncDatabase).toHaveBeenCalledWith({
    schema: 'schema',
    database: { dbFilename: FILE, worker: '/@powersync/worker.js', vfs: 'SimpleOpfsVFS' },
    sync: { worker: '/@powersync/worker.js' },
  });
});

test.each<[string, Browser]>([
  [
    'the browser has no OPFS or refuses it (WebKitGTK, private windows)',
    { databases: [], opfs: false },
  ],
  [
    'the database is already in IndexedDB, with commands that may wait for upload',
    { databases: [FILE] },
  ],
])('[T0.5-13] IndexedDB when %s', async (_, setting) => {
  restore = browser(setting);
  expect(await chooseStorage(FILE)).toBe('indexeddb');
  await openDatabase(USER);
  expect(PowerSyncDatabase).toHaveBeenCalledWith(
    expect.objectContaining({
      database: expect.objectContaining({ vfs: 'IDBBatchAtomicVFS' }) as object,
    }),
  );
});

test('[T0.5-13] a browser that cannot list its databases, or another user’s, still uses OPFS', async () => {
  restore = browser({});
  expect(await chooseStorage(FILE)).toBe('opfs');
  restore();
  restore = browser({ databases: ['dawwen-someone-else.db'] });
  expect(await chooseStorage(FILE)).toBe('opfs');
});

test('[T0.5-13] the browser is asked once to keep the storage', async () => {
  restore = browser({ databases: [] });
  expect(await keepStorage()).toBe(true);
  expect(persist).toHaveBeenCalledTimes(1);
  restore();
  // Already kept: no question, which Firefox would show to the user.
  restore = browser({ persisted: true });
  expect(await keepStorage()).toBe(true);
  expect(persist).not.toHaveBeenCalled();
  restore();
  // Refused or dismissed: not asked again at the next start.
  restore = browser({ grants: false });
  expect(await keepStorage()).toBe(false);
  expect(await keepStorage()).toBe(false);
  expect(persist).toHaveBeenCalledTimes(1);
});

test('[T0.5-13] the desktop app opens its database without a shared worker, which WebKitGTK refuses', async () => {
  restore = browser({ databases: [], opfs: false });
  jest.mocked(isTauri).mockReturnValue(true);
  try {
    await openDatabase(USER);
  } finally {
    jest.mocked(isTauri).mockReturnValue(false);
  }
  expect(PowerSyncDatabase).toHaveBeenCalledWith(
    expect.objectContaining({
      database: expect.objectContaining({
        enableMultiTabs: false,
        vfs: 'IDBBatchAtomicVFS',
      }) as object,
    }),
  );
  expect(persist).toHaveBeenCalled();
});

test('[T0.5-07] the client of a signed-in browser syncs as its user and device, with the build of the web, over a WebSocket', async () => {
  restore = browser({ databases: [] });
  const who = { userId: USER, tenantId: 't', deviceId: 'd' };
  const started = await startSync(who, {} as SessionManager);
  expect(started?.client).toBeInstanceOf(SyncClient);
  expect(SyncClient).toHaveBeenCalledWith(
    expect.objectContaining({
      powerSyncUrl: 'http://localhost:8180',
      session: { tenantId: 't', userId: USER },
      deviceId: 'd',
      buildId: 'web-0',
      // WebKit never reports a reset HTTP/2 stream, so it would not connect again after PowerSync restarts (SPIKE-01).
      transport: 'web-socket',
    }),
  );
});
