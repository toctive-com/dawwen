// SPDX-License-Identifier: AGPL-3.0-only
// The phone's half of starting sync (T0.5-07): PowerSync on op-sqlite with SQLCipher, one file per user, the key in the
// Keychain or the Keystore (F0.5 "On-device protection"). The native layer is replaced; the emulator and simulator of
// the mobile build open the real one (scripts/opens-on-*.sh, src/sync/check.native.ts).
import { SyncClient } from '@dawwen/sync/client';
import { PowerSyncDatabase } from '@powersync/react-native';
import { Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import type { SessionManager } from '../src/auth/session';
import {
  deleteDatabase,
  keyNameOf,
  keyOf,
  newKey,
  openDatabase,
  pruneQuarantine,
  QUARANTINE_DAYS,
  quarantineDatabase,
  removeDatabase,
} from '../src/sync/database.native.ts';
import { lostEditsOf } from '../src/sync/lost-edits.native.ts';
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

const NOW = new Date('2026-12-25T10:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

describe('a file whose key is gone', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  });
  afterEach(() => jest.useRealTimers());

  test('[T0.5-07] goes into quarantine with its journal, a new file starts, and the user is told once', async () => {
    // A backup restored to another iPhone: the documents come back, the Keychain item of THIS_DEVICE_ONLY does not.
    const user = newUser();
    const other = fileOf(newUser());
    for (const suffix of ['', '-wal', '-shm'])
      files.set(`${fileOf(user)}${suffix}`, `old${suffix}`);
    files.set(other, 'rows of another user');
    await openDatabase(user);
    const aside = `${fileOf(user)}.orphaned-${NOW.getTime()}`;
    expect(Object.fromEntries(files)).toEqual({
      [other]: 'rows of another user',
      [aside]: 'old',
      [`${aside}-wal`]: 'old-wal',
      [`${aside}-shm`]: 'old-shm',
      [`dawwen-${user}.lost-edits`]: NOW.toISOString(),
    });
    expect(opened()[0]?.database.dbFilename).toBe(fileOf(user));
    expect(items.get(keyNameOf(user))).toMatch(RAW_KEY);
    expect(lostEditsOf(user)).toEqual(NOW);
    // Read once: the note is gone, the notice stays while the app runs.
    expect(files.has(`dawwen-${user}.lost-edits`)).toBe(false);
    expect(lostEditsOf(user)).toEqual(NOW);
  });

  test('[T0.5-07] a stored value that is not a key counts as no key', async () => {
    const user = newUser();
    items.set(keyNameOf(user), 'passphrase');
    files.set(fileOf(user), 'unreadable');
    await openDatabase(user);
    expect(items.get(keyNameOf(user))).toMatch(RAW_KEY);
    expect(files.has(fileOf(user))).toBe(false);
    expect(files.get(`${fileOf(user)}.orphaned-${NOW.getTime()}`)).toBe('unreadable');
    expect(lostEditsOf(user)).toEqual(NOW);
  });

  test('[T0.5-07] a new user has nothing to lose: no quarantine and no notice', async () => {
    const user = newUser();
    files.set(`${fileOf(user)}-journal`, 'left by a crash');
    await openDatabase(user);
    expect([...files.keys()]).toEqual([]);
    expect(lostEditsOf(user)).toBeUndefined();
  });
});

test(`[T0.5-07] databases in quarantine for more than ${QUARANTINE_DAYS} days are deleted, of every user`, () => {
  const old = NOW.getTime() - QUARANTINE_DAYS * DAY_MS - 1;
  const recent = NOW.getTime() - QUARANTINE_DAYS * DAY_MS + 1;
  const kept = [
    `dawwen-a.db.orphaned-${recent}`,
    `dawwen-a.db.orphaned-${recent}-wal`,
    'dawwen-a.db',
    'notes.orphaned-1',
  ];
  for (const name of [
    `dawwen-a.db.orphaned-${old}`,
    `dawwen-a.db.orphaned-${old}-wal`,
    `dawwen-b.db.orphaned-${old}-shm`,
    ...kept,
  ])
    files.set(name, 'x');
  pruneQuarantine(NOW);
  expect([...files.keys()]).toEqual(kept);
});

test('[T0.5-07] a start prunes the quarantine, and a failure to prune does not stop it', async () => {
  files.set('dawwen-a.db.orphaned-0', 'x');
  await openDatabase(newUser());
  expect(files.has('dawwen-a.db.orphaned-0')).toBe(false);

  jest.spyOn(Paths.document, 'list').mockImplementationOnce(() => {
    throw new Error('no access');
  });
  await expect(openDatabase(newUser())).resolves.toBeDefined();
});

test('the quarantine of a database that is not there reports none', () => {
  expect(quarantineDatabase('dawwen-missing.db', NOW)).toBe(false);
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

test('[F0.4-AC6] the remote wipe deletes the database, its journal, the quarantine and the key of that user only', async () => {
  const user = newUser();
  const other = newUser();
  await openDatabase(user);
  await openDatabase(other);
  files.set(fileOf(user), 'rows');
  files.set(`${fileOf(user)}-wal`, 'journal');
  files.set(`${fileOf(user)}.orphaned-1`, 'old rows');
  files.set(`dawwen-${user}.lost-edits`, NOW.toISOString());
  files.set(fileOf(other), 'their rows');
  const otherKey = items.get(keyNameOf(other));

  await deleteDatabase(user);

  expect([...files.keys()]).toEqual([fileOf(other)]);
  expect(items.has(keyNameOf(user))).toBe(false);
  expect(items.get(keyNameOf(other))).toBe(otherKey);
  // A later sign-in of that user starts empty, with a new key, and is told of no loss.
  await openDatabase(user);
  expect(items.get(keyNameOf(user))).toMatch(RAW_KEY);
  expect(lostEditsOf(user)).toBeUndefined();
});

test('the remote wipe deletes the key even when a file cannot be deleted', async () => {
  const user = newUser();
  await openDatabase(user);
  const list = jest.spyOn(Paths.document, 'list').mockImplementationOnce(() => {
    throw new Error('disk');
  });
  await expect(deleteDatabase(user)).rejects.toThrow('disk');
  expect(items.has(keyNameOf(user))).toBe(false);
  list.mockRestore();
});
