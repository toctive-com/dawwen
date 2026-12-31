// SPDX-License-Identifier: AGPL-3.0-only
// PowerSync's database in a browser and in the desktop app. Phones use database.native.ts.
import { APP_SCHEMA } from '@dawwen/sync/client';
import type { CommonPowerSyncDatabase, WASQLiteVFS } from '@powersync/web';
import { isTauri } from '@tauri-apps/api/core';
import { fileOf } from './file';

/**
 * Metro cannot bundle PowerSync's worker, so `powersync-web copy-assets` puts the built one into public/ before every
 * build (package.json). One worker runs SQLite, the stream and, for OPFS, the nested worker that holds the files.
 */
const WORKER = '/@powersync/worker.js';

/** Where the SQLite file lives: the origin private file system, or IndexedDB where a browser has no OPFS. */
export type Storage = 'opfs' | 'indexeddb';

const VFS = {
  // Two pre-opened files in a dedicated worker; needs no cross-origin isolation (docs/sync.md, "Web and desktop").
  opfs: 'SimpleOpfsVFS',
  indexeddb: 'IDBBatchAtomicVFS',
} as const satisfies Record<Storage, `${WASQLiteVFS}`>;

/**
 * The store that already holds `file`, otherwise OPFS where the browser has it, otherwise IndexedDB. A database never
 * moves: a new one would start empty and lose the commands that wait for upload. Both stores are looked at, because
 * either may hold the file:
 * - OPFS first: when OPFS failed once at a start, PowerSync made an empty database in IndexedDB, and the one in OPFS
 *   still holds the rows and the queue.
 * - Then IndexedDB, where every database of a browser without OPFS lies, and those of the first web builds.
 *
 * The desktop app on Linux (WebKitGTK) has no OPFS, so it keeps IndexedDB in its data directory (docs/desktop.md).
 */
export async function chooseStorage(file: string): Promise<Storage> {
  if (await isInOpfs(file)) return 'opfs';
  if (await isInIndexedDb(file)) return 'indexeddb';
  return (await hasOpfs()) ? 'opfs' : 'indexeddb';
}

/** SimpleOpfsVFS keeps a database as the folder `powersync/<file>` with the file `database` in it. */
async function isInOpfs(file: string): Promise<boolean> {
  try {
    const root = await globalThis.navigator.storage.getDirectory();
    const folder = await (await root.getDirectoryHandle('powersync')).getDirectoryHandle(file);
    await folder.getFileHandle('database');
    return true;
  } catch {
    return false;
  }
}

async function isInIndexedDb(file: string): Promise<boolean> {
  const indexedDb = globalThis.indexedDB as IDBFactory | undefined;
  if (!indexedDb) return false;
  try {
    // Firefox before 126 cannot list them.
    if (typeof indexedDb.databases !== 'function')
      return await opensWithoutCreating(indexedDb, file);
    return (await indexedDb.databases()).some(({ name }) => name === file);
  } catch {
    return false;
  }
}

/**
 * Opens `file` without a version: a database that exists opens, and a new one would be created with version 1, so its
 * upgrade is aborted, which leaves nothing behind.
 */
function opensWithoutCreating(indexedDb: IDBFactory, file: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request = indexedDb.open(file);
    request.onupgradeneeded = () => {
      request.transaction?.abort();
      resolve(false);
    };
    request.onsuccess = () => {
      request.result.close();
      resolve(true);
    };
    request.onerror = () => resolve(false);
  });
}

async function hasOpfs(): Promise<boolean> {
  if (typeof Worker === 'undefined' || typeof globalThis.FileSystemFileHandle === 'undefined')
    return false;
  try {
    // Refused in private windows of Firefox and Safari.
    await globalThis.navigator.storage.getDirectory();
    return true;
  } catch {
    return false;
  }
}

/** Set once the browser was asked, so that Firefox, which asks the user, does not ask again at every start. */
const ASKED = 'dawwen.storage_persist_asked';

/**
 * Asks the browser once per device to keep the database under storage pressure (F0.5 "On-device protection").
 * Chromium and WebView2 decide by themselves, Firefox asks the user. Safari's 7-day rule is separate: see
 * `storage-notice.tsx`.
 */
export async function keepStorage(): Promise<boolean> {
  const storage = globalThis.navigator?.storage;
  if (typeof storage?.persist !== 'function') return false;
  try {
    if (await storage.persisted()) return true;
    if (localStorage.getItem(ASKED) === 'yes') return false;
    localStorage.setItem(ASKED, 'yes');
    return await storage.persist();
  } catch {
    return false;
  }
}

/**
 * The database of `userId`. Signing out keeps it (F0.4: a session that ends never deletes local data).
 *
 * In a browser every tab of the user opens the same file, and PowerSync's defaults coordinate them: a shared worker
 * holds the database and the one stream of all tabs; where PowerSync does not use one (Safari, phones' browsers), each
 * tab opens the file in turn under navigator locks, and one tab at a time streams.
 *
 * The desktop app has one window and no shared worker: WebKitGTK refuses the `import()` of PowerSync's chunks inside a
 * shared worker on `tauri://localhost`, while a dedicated worker loads them (SPIKE-01, "Desktop on Linux").
 */
export async function openDatabase(userId: string): Promise<CommonPowerSyncDatabase> {
  const dbFilename = fileOf(userId);
  const storage = await chooseStorage(dbFilename);
  // The desktop's web view can evict its data on a full disk too (WebView2 is Chromium).
  void keepStorage();
  const isDesktop = isTauri();
  // Loaded at the first sign-in, not with the first route (06-quality §5): PowerSync, its SQLite and its streams are
  // about a fifth of the JavaScript the sign-in page would otherwise wait for.
  const { PowerSyncDatabase, WASQLiteVFS, createConsoleLogger, LogLevels } =
    await import('@powersync/web');
  let debug = false;
  try {
    debug = localStorage.getItem('dawwen.debug_sync') === '1';
  } catch {
    // No storage.
  }
  return new PowerSyncDatabase({
    ...(debug ? { logger: createConsoleLogger({ minLevel: LogLevels.debug }) } : {}),
    schema: APP_SCHEMA,
    database: {
      dbFilename,
      worker: WORKER,
      vfs: WASQLiteVFS[VFS[storage]],
      ...(isDesktop ? { enableMultiTabs: false } : {}),
    },
    sync: { worker: WORKER },
  });
}

/**
 * Deletes `userId`'s database from both stores, for the remote wipe only (auth/erase-local.ts). The database must be
 * closed first (`SyncSlot`). A tab that still holds it keeps IndexedDB's deletion waiting until it closes, which its own
 * refused session makes it do.
 */
export async function deleteDatabase(userId: string): Promise<void> {
  const file = fileOf(userId);
  try {
    const root = await globalThis.navigator.storage.getDirectory();
    await (await root.getDirectoryHandle('powersync')).removeEntry(file, { recursive: true });
  } catch {
    // No OPFS, or no database there.
  }
  const indexedDb = globalThis.indexedDB as IDBFactory | undefined;
  if (!indexedDb) return;
  await new Promise<void>((resolve) => {
    const request = indexedDb.deleteDatabase(file);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}
