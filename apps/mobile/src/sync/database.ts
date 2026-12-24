// SPDX-License-Identifier: AGPL-3.0-only
// PowerSync's database in a browser and in the desktop app. Phones use database.native.ts.
import { APP_SCHEMA } from '@dawwen/sync/client';
import { type CommonPowerSyncDatabase, PowerSyncDatabase, WASQLiteVFS } from '@powersync/web';
import { isTauri } from '@tauri-apps/api/core';

/**
 * Metro cannot bundle PowerSync's worker, so `powersync-web copy-assets` puts the built one into public/ before every
 * build (package.json). One worker runs SQLite, the stream and, for OPFS, the nested worker that holds the files.
 */
const WORKER = '/@powersync/worker.js';

/** Where the SQLite file lives: the origin private file system, or IndexedDB where a browser has no OPFS. */
export type Storage = 'opfs' | 'indexeddb';

const VFS: Record<Storage, WASQLiteVFS> = {
  // Two pre-opened files in a dedicated worker; needs no cross-origin isolation (docs/sync.md, "Web and desktop").
  opfs: WASQLiteVFS.SimpleOpfsVFS,
  indexeddb: WASQLiteVFS.IDBBatchAtomicVFS,
};

/** One file per user, so that another account on the same browser never sees these rows. */
export const fileOf = (userId: string) => `dawwen-${userId}.db`;

/**
 * OPFS where the browser has it, otherwise IndexedDB. The choice never moves a database: a file that is already in
 * IndexedDB stays there, because a new one would start empty and lose the commands that wait for upload. The desktop
 * app on Linux (WebKitGTK) has no OPFS, so it keeps IndexedDB in its data directory (docs/desktop.md).
 */
export async function chooseStorage(file: string): Promise<Storage> {
  if (await isInIndexedDb(file)) return 'indexeddb';
  return (await hasOpfs()) ? 'opfs' : 'indexeddb';
}

async function isInIndexedDb(file: string): Promise<boolean> {
  try {
    // Firefox before 126 cannot list them; its database is then new or already in OPFS.
    const databases = (await globalThis.indexedDB?.databases?.()) ?? [];
    return databases.some(({ name }) => name === file);
  } catch {
    return false;
  }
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
  return new PowerSyncDatabase({
    schema: APP_SCHEMA,
    database: {
      dbFilename,
      worker: WORKER,
      vfs: VFS[storage],
      ...(isDesktop ? { enableMultiTabs: false } : {}),
    },
    sync: { worker: WORKER },
  });
}
