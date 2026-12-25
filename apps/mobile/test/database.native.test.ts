// SPDX-License-Identifier: AGPL-3.0-only
// The phone's half of starting sync (T0.5-07): PowerSync on op-sqlite with SQLCipher, one file per user, the key in the
// Keychain or the Keystore (F0.5 "On-device protection"). The native layer is replaced; the emulator and simulator of
// the mobile build open the real one (scripts/opens-on-*.sh, src/sync/check.native.ts).
import { SyncClient } from '@dawwen/sync/client';
import { PowerSyncDatabase } from '@powersync/react-native';
import * as SecureStore from 'expo-secure-store';
import type { SessionManager } from '../src/auth/session';
import {
  keyNameOf,
  keyOf,
  newKey,
  openDatabase,
  removeDatabase,
} from '../src/sync/database.native.ts';
import { startSync } from '../src/sync/start';
import { files } from './file-system';
import { items } from './secure-store';

jest.mock('@dawwen/sync/client', () => ({ APP_SCHEMA: 'schema', SyncClient: jest.fn() }));

/** Each test has users of its own: the module keeps a found key for as long as the app runs. */
let next = 0;
const newUser = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
const fileOf = (user: string) => `dawwen-${user}.db`;
const RAW_KEY = /^x'[0-9a-f]{64}'$/;
const KEYCHAIN = { keychainAccessible: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY' };

interface Opened {
  schema: unknown;
  database: { dbFilename: string; dbLocation: string; sqliteOptions: { encryptionKey: string } };
}
const opened = () =>
  jest.mocked(PowerSyncDatabase).mock.calls.map(([options]) => options as Opened);

beforeEach(() => {
  files.clear();
  jest.mocked(PowerSyncDatabase).mockClear();
});

test('[T0.5-07] a phone opens one encrypted database per user in the documents directory', async () => {
  const user = newUser();
  await openDatabase(user);
  const key = items.get(keyNameOf(user));
  expect(key).toMatch(RAW_KEY);
  expect(opened()).toEqual([
    {
      schema: 'schema',
      database: {
        dbFilename: fileOf(user),
        // op-sqlite wants a path, not the file:// address of expo-file-system.
        dbLocation: '/data/user/0/com.toctive.dawwen.dev/files',
        sqliteOptions: { encryptionKey: key },
      },
    },
  ]);
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(keyNameOf(user), key, KEYCHAIN);

  const other = newUser();
  await openDatabase(other);
  expect(opened()[1]?.database).toMatchObject({ dbFilename: fileOf(other) });
  expect(items.get(keyNameOf(other))).not.toBe(key);
});

test('[T0.5-07] the key is kept: the next start opens the same file with it and leaves the file alone', async () => {
  const user = newUser();
  const key = newKey();
  items.set(keyNameOf(user), key);
  files.set(fileOf(user), 'rows');
  await openDatabase(user);
  expect(opened()[0]?.database.sqliteOptions).toEqual({ encryptionKey: key });
  expect(files.get(fileOf(user))).toBe('rows');
  expect(items.get(keyNameOf(user))).toBe(key);
});

test('[T0.5-07] a file whose key is gone is deleted with its journal before a new key is made', async () => {
  // A backup restored to another iPhone: the documents come back, the Keychain item of THIS_DEVICE_ONLY does not.
  const user = newUser();
  const other = fileOf(newUser());
  for (const suffix of ['', '-wal', '-shm']) files.set(`${fileOf(user)}${suffix}`, 'old');
  files.set(other, 'rows of another user');
  await openDatabase(user);
  expect([...files.keys()]).toEqual([other]);
  expect(items.get(keyNameOf(user))).toMatch(RAW_KEY);
});

test('[T0.5-07] a stored value that is not a key is replaced, and its file with it', async () => {
  const user = newUser();
  items.set(keyNameOf(user), 'passphrase');
  files.set(fileOf(user), 'unreadable');
  await openDatabase(user);
  expect(items.get(keyNameOf(user))).toMatch(RAW_KEY);
  expect(files.has(fileOf(user))).toBe(false);
});

test('[T0.5-07] two starts at once share one key', async () => {
  const user = newUser();
  const [first, second] = await Promise.all([keyOf(user), keyOf(user)]);
  expect(first).toBe(second);
  expect(
    jest.mocked(SecureStore.setItemAsync).mock.calls.filter(([name]) => name === keyNameOf(user)),
  ).toHaveLength(1);
});

test('[T0.5-07] without the Keychain the database is not opened, and a later start asks again', async () => {
  const user = newUser();
  jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keystore unavailable'));
  await expect(openDatabase(user)).rejects.toThrow('keystore unavailable');
  expect(PowerSyncDatabase).not.toHaveBeenCalled();
  await openDatabase(user);
  expect(opened()[0]?.database.sqliteOptions?.encryptionKey).toMatch(RAW_KEY);
});

test('a new key is 32 random bytes in hexadecimal', () => {
  const keys = new Set(Array.from({ length: 50 }, newKey));
  expect(keys.size).toBe(50);
  for (const key of keys) expect(key).toMatch(RAW_KEY);
});

test('removing a database that is not there does nothing', () => {
  files.set('dawwen-other.db', 'rows');
  removeDatabase('dawwen-missing.db');
  expect([...files.keys()]).toEqual(['dawwen-other.db']);
});

test('[T0.5-07] a phone syncs with the client of the web: channel ios, the WebSocket stream', async () => {
  const user = newUser();
  const session = { accessToken: jest.fn(), handleError: jest.fn() } as unknown as SessionManager;
  await startSync({ userId: user, tenantId: newUser(), deviceId: newUser() }, session);
  expect(jest.mocked(SyncClient).mock.calls[0]?.[0]).toMatchObject({
    db: jest.mocked(PowerSyncDatabase).mock.instances[0],
    session: { userId: user },
    buildId: 'ios-0',
    transport: 'web-socket',
  });
});
