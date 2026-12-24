// SPDX-License-Identifier: AGPL-3.0-only
// The browser's and the desktop's half of starting sync. The other tests run the half for phones, which has none yet.
import { SyncClient } from '@dawwen/sync/client';
import { PowerSyncDatabase } from '@powersync/web';
import { isTauri } from '@tauri-apps/api/core';
import type { SessionManager } from '../src/auth/session';
import { channelOf } from '../src/sync/channel.ts';
import { openDatabase } from '../src/sync/database.ts';
import { startSync } from '../src/sync/start.ts';

jest.mock('@powersync/web', () => ({ PowerSyncDatabase: jest.fn() }), { virtual: true });
jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false) }));
jest.mock('@dawwen/sync/client', () => ({ APP_SCHEMA: 'schema', SyncClient: jest.fn() }));
jest.mock('../src/sync/database', () => jest.requireActual<object>('../src/sync/database.ts'));
jest.mock('../src/sync/channel', () => jest.requireActual<object>('../src/sync/channel.ts'));

const USER = '00000000-0000-4000-8000-000000000001';

test('a browser builds for the web channel, the desktop app for its own', () => {
  expect(channelOf()).toBe('web');
  jest.mocked(isTauri).mockReturnValueOnce(true);
  expect(channelOf()).toBe('desktop');
});

test('[T0.5-07] each user has a database of their own, with the worker that the build copied', () => {
  openDatabase(USER);
  expect(PowerSyncDatabase).toHaveBeenCalledWith({
    schema: 'schema',
    database: { dbFilename: `dawwen-${USER}.db`, worker: '/@powersync/worker.js' },
    sync: { worker: '/@powersync/worker.js' },
  });
});

test('[SPIKE-01] the desktop app on tauri://localhost opens no database, because WebKit refuses the worker there', () => {
  jest.mocked(PowerSyncDatabase).mockClear();
  Object.defineProperty(globalThis, 'location', {
    value: { protocol: 'tauri:' },
    configurable: true,
  });
  try {
    expect(openDatabase(USER)).toBeUndefined();
    expect(
      startSync({ userId: USER, tenantId: 't', deviceId: 'd' }, {} as SessionManager),
    ).toBeUndefined();
  } finally {
    Reflect.deleteProperty(globalThis, 'location');
  }
  expect(PowerSyncDatabase).not.toHaveBeenCalled();
});

test('[T0.5-07] the client of a signed-in browser syncs as its user and device, with the build of the web, over a WebSocket', () => {
  const who = { userId: USER, tenantId: 't', deviceId: 'd' };
  const started = startSync(who, {} as SessionManager);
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
