// SPDX-License-Identifier: AGPL-3.0-only
// The check that the mobile build runs on an emulator and a simulator (src/sync/check.native.ts, /dev/database). Here the
// native layer is replaced, to pin what the check asks of it and what it leaves behind.
import { open } from '@op-engineering/op-sqlite';
import { PowerSyncDatabase } from '@powersync/react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import Constants from 'expo-constants';
import { CHECK_DONE, CHECK_FILE, CHECK_REQUEST, checkDatabase } from '../src/sync/check.native.ts';
import { files } from './file-system';

jest.mock('@dawwen/sync/client', () => ({
  ...jest.requireActual<object>('./sync-client'),
  APP_SCHEMA: 'schema',
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

interface Native {
  /** What `PRAGMA cipher_version` answers: nothing without SQLCipher. */
  cipher?: string;
  /** Whether the file opens without the key. */
  plain?: boolean;
  init?: () => Promise<void>;
}

const close = jest.fn(() => Promise.resolve());
const closePlain = jest.fn();

function native({ cipher = '4.11.0 community', plain = false, init }: Native = {}) {
  jest.mocked(PowerSyncDatabase).mockImplementation(function (
    this: object,
    { database }: { database: { dbFilename: string } },
  ) {
    // PowerSync creates the file as it opens it.
    files.set(database.dbFilename, 'encrypted');
    return Object.assign(this, {
      init: init ?? (() => Promise.resolve()),
      get: () => Promise.resolve({ powersync: '0.5.5' }),
      getOptional: () => Promise.resolve(cipher ? { cipher_version: cipher } : null),
      close,
    });
  } as never);
  jest.mocked(open).mockReturnValue({
    executeSync: () => {
      if (!plain) throw new Error('file is not a database');
      return { rows: [] };
    },
    close: closePlain,
  } as never);
}

beforeEach(() => {
  files.clear();
  jest.clearAllMocks();
});

test('[T0.5-07] the check opens PowerSync with SQLCipher and leaves an encrypted file behind', async () => {
  files.set(`${CHECK_FILE}-wal`, 'of an earlier check');
  native();
  await expect(checkDatabase()).resolves.toEqual({
    powersync: '0.5.5',
    sqlcipher: '4.11.0 community',
  });
  const [options] = jest.mocked(PowerSyncDatabase).mock.calls[0] ?? [];
  expect(options).toMatchObject({
    schema: 'schema',
    database: {
      dbFilename: CHECK_FILE,
      sqliteOptions: { encryptionKey: expect.stringMatching(/^x'/) as string },
    },
  });
  expect(open).toHaveBeenCalledWith({
    name: CHECK_FILE,
    location: '/data/user/0/com.toctive.dawwen.dev/files',
  });
  expect(close).toHaveBeenCalled();
  expect(closePlain).toHaveBeenCalled();
  expect([...files.keys()]).toEqual([CHECK_FILE]);
});

test.each<[string, Native, string]>([
  ['SQLite without SQLCipher', { cipher: '' }, 'SQLite was built without SQLCipher'],
  [
    'a file that opens without its key',
    { plain: true },
    'the database can be read without its key',
  ],
  [
    'PowerSync without its extension',
    { init: () => Promise.reject(new Error('no such function: powersync_init')) },
    'no such function: powersync_init',
  ],
])('[T0.5-07] the check fails for %s and removes its file', async (_case, setup, message) => {
  native(setup);
  await expect(checkDatabase()).rejects.toThrow(message);
  expect(files.size).toBe(0);
  expect(close).toHaveBeenCalled();
});

const variant = (name: string | undefined) => {
  (Constants.expoConfig as { extra: { variant?: string | undefined } }).extra.variant = name;
};

describe('/dev/database', () => {
  test('shows the result in one line that the scripts of the mobile build read', async () => {
    variant('preview');
    native();
    await renderRouter('./app', { initialUrl: '/dev/database' });
    expect(
      await screen.findByText('database-check: ok, powersync 0.5.5, sqlcipher 4.11.0 community'),
    ).toBeOnTheScreen();
  });

  test('shows why the check failed', async () => {
    variant('development');
    native({ cipher: '' });
    await renderRouter('./app', { initialUrl: '/dev/database' });
    expect(
      await screen.findByText('database-check: failed, SQLite was built without SQLCipher'),
    ).toBeOnTheScreen();
  });

  test.each(['production', undefined])('is not there in a %s build', async (name) => {
    variant(name);
    native();
    await renderRouter('./app', { initialUrl: '/dev/database' });
    expect(screen.queryByTestId('database-check')).toBeNull();
    // The signed-in user's own database opens as always; the check's never does.
    const names = jest
      .mocked(PowerSyncDatabase)
      .mock.calls.map(
        ([options]) => (options as { database: { dbFilename: string } }).database.dbFilename,
      );
    expect(names).not.toContain(CHECK_FILE);
  });
});

describe('a check asked for by a file (scripts/opens-on-ios.sh)', () => {
  const checks = () =>
    jest
      .mocked(PowerSyncDatabase)
      .mock.calls.filter(
        ([options]) =>
          (options as { database: { dbFilename: string } }).database.dbFilename === CHECK_FILE,
      );

  test('runs once at the start of a preview build and leaves its file', async () => {
    variant('preview');
    native();
    files.set(CHECK_REQUEST, '');
    await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => expect(files.has(CHECK_DONE)).toBe(true));
    expect(files.get(CHECK_DONE)).toBe(
      'database-check: ok, powersync 0.5.5, sqlcipher 4.11.0 community\n',
    );
    expect(files.has(CHECK_REQUEST)).toBe(false);
    expect(files.has(CHECK_FILE)).toBe(true);
    expect(checks()).toHaveLength(1);
  });

  test('writes why it failed, in place of the result of an earlier check', async () => {
    variant('preview');
    native({ cipher: '' });
    files.set(CHECK_REQUEST, '');
    files.set(CHECK_DONE, 'database-check: ok, of an earlier start\n');
    await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() =>
      expect(files.get(CHECK_DONE)).toBe(
        'database-check: failed, SQLite was built without SQLCipher\n',
      ),
    );
    expect(files.has(CHECK_FILE)).toBe(false);
  });

  test('does not run without the file', async () => {
    variant('development');
    native();
    await renderRouter('./app', { initialUrl: '/' });
    expect(checks()).toHaveLength(0);
  });

  test.each(['production', undefined])('is ignored by a %s build', async (name) => {
    variant(name);
    native();
    files.set(CHECK_REQUEST, '');
    await renderRouter('./app', { initialUrl: '/' });
    expect(files.has(CHECK_REQUEST)).toBe(true);
    expect(files.has(CHECK_DONE)).toBe(false);
    expect(checks()).toHaveLength(0);
  });
});
