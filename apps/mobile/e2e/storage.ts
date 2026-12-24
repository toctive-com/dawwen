// SPDX-License-Identifier: AGPL-3.0-only
// Where the page keeps the database of its user (T0.5-13, src/sync/database.ts): in OPFS, or in IndexedDB.
import type { Page } from '@playwright/test';

/** The name that src/sync/database.ts gives the database of a user. */
export const DATABASE = /^dawwen-[\w-]+\.db$/;

export interface Stores {
  /** False where the browser refuses OPFS (Playwright's WebKit). */
  hasOpfs: boolean;
  /** The folders below `powersync/` of OPFS: SimpleOpfsVFS keeps each database as one. */
  opfs: string[];
  /** The files of the first database folder there. */
  files: string[];
  /** The IndexedDB databases of the page. */
  indexedDb: string[];
}

export function stores(page: Page): Promise<Stores> {
  return page.evaluate(async () => {
    const list = async (folder: FileSystemDirectoryHandle) => {
      const names: string[] = [];
      for await (const name of folder.keys()) names.push(name);
      return names;
    };
    const indexedDb = (await indexedDB.databases()).map(({ name }) => name ?? '');
    let root: FileSystemDirectoryHandle;
    try {
      root = await navigator.storage.getDirectory();
    } catch {
      return { hasOpfs: false, opfs: [], files: [], indexedDb };
    }
    const folder = await root.getDirectoryHandle('powersync').catch(() => undefined);
    if (!folder) return { hasOpfs: true, opfs: [], files: [], indexedDb };
    const opfs = await list(folder);
    const first = opfs.find((name) => name.startsWith('dawwen-'));
    const files = first ? await list(await folder.getDirectoryHandle(first)) : [];
    return { hasOpfs: true, opfs, files, indexedDb };
  });
}
