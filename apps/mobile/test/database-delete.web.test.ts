// SPDX-License-Identifier: AGPL-3.0-only
// The remote wipe of a browser's and the desktop's database (F0.4 AC 6): the file goes from OPFS and from IndexedDB,
// whichever holds it. database-check and sync.web test the rest of database.ts.
import { deleteDatabase } from '../src/sync/database.ts';

jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false) }));
jest.mock('@dawwen/sync/client', () => ({ APP_SCHEMA: 'schema' }));

const USER = '00000000-0000-4000-8000-000000000001';
const FILE = `dawwen-${USER}.db`;

const removeEntry = jest.fn<Promise<void>, [string, { recursive: boolean }]>();
const deleteRequests: string[] = [];
let outcome: 'success' | 'error' | 'blocked' = 'success';

function define(target: object, key: string, value: unknown) {
  Object.defineProperty(target, key, { value, configurable: true, writable: true });
}

beforeEach(() => {
  removeEntry.mockReset().mockResolvedValue(undefined);
  deleteRequests.length = 0;
  outcome = 'success';
  define(globalThis.navigator, 'storage', {
    getDirectory: () =>
      Promise.resolve({
        getDirectoryHandle: (name: string) =>
          name === 'powersync'
            ? Promise.resolve({ removeEntry })
            : Promise.reject(new DOMException('No', 'NotFoundError')),
      }),
  });
  define(globalThis, 'indexedDB', {
    deleteDatabase: (name: string) => {
      deleteRequests.push(name);
      const request = {} as Record<string, (() => void) | undefined>;
      setTimeout(() => request[`on${outcome}`]?.());
      return request;
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'indexedDB');
  Reflect.deleteProperty(globalThis.navigator, 'storage');
});

test('[F0.4-AC6] deletes the folder of the database in OPFS and the database of that name in IndexedDB', async () => {
  await deleteDatabase(USER);
  expect(removeEntry).toHaveBeenCalledWith(FILE, { recursive: true });
  expect(deleteRequests).toEqual([FILE]);
});

test.each(['error', 'blocked'] as const)(
  'an IndexedDB deletion that is %s does not hold the sign-out',
  async (answer) => {
    outcome = answer;
    removeEntry.mockRejectedValue(new DOMException('No', 'NotFoundError'));
    await expect(deleteDatabase(USER)).resolves.toBeUndefined();
    expect(deleteRequests).toEqual([FILE]);
  },
);

test('a browser without OPFS or IndexedDB has nothing to delete', async () => {
  Reflect.deleteProperty(globalThis, 'indexedDB');
  define(globalThis.navigator, 'storage', {
    getDirectory: () => Promise.reject(new DOMException('No', 'SecurityError')),
  });
  await expect(deleteDatabase(USER)).resolves.toBeUndefined();
});
