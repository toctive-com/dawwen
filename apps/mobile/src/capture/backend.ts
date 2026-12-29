// SPDX-License-Identifier: AGPL-3.0-only
// The capture directory of a browser and of the desktop app (the Tauri shell runs the web build, so its files lie in
// the web view's storage inside the app data directory, docs/desktop.md). Phones use backend.native.ts.
import { hasCaptureDatabase, openIndexedDbBackend } from './indexeddb';
import { hasOpfsDirectory, hasWritableOpfs, openOpfsBackend } from './opfs';
import type { FileBackend } from './store';

export type CaptureStorage = 'opfs' | 'indexeddb';

/**
 * The store that already holds capture files, otherwise OPFS where a page can write it, otherwise IndexedDB. Files never
 * move between stores: audio waiting for upload in one must not be forgotten when the browser gains the other (like
 * the database, sync/database.ts `chooseStorage`).
 */
export async function chooseCaptureStorage(): Promise<CaptureStorage> {
  const writable = await hasWritableOpfs();
  if (writable && (await hasOpfsDirectory())) return 'opfs';
  if (await hasCaptureDatabase(globalThis.indexedDB)) return 'indexeddb';
  return writable ? 'opfs' : 'indexeddb';
}

export async function openCaptureBackend(): Promise<FileBackend> {
  return (await chooseCaptureStorage()) === 'opfs' ? openOpfsBackend() : openIndexedDbBackend();
}
