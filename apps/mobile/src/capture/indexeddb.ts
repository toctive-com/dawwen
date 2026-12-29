// SPDX-License-Identifier: AGPL-3.0-only
// The capture directory in IndexedDB, where a browser has no OPFS it can write from a page (E1 F1.2 "Local file
// store": "fallback IndexedDB blob"): Safari before 26, private windows, the desktop app on Linux (WebKitGTK).
// backend.ts chooses it. Every operation is one transaction, so it is all or nothing like a rename on a disk.
import type { FileBackend } from './store';

export const CAPTURE_DATABASE = 'dawwen-captures';
const FILES = 'files';

/**
 * A file: the chunks of audio as they were appended, which keeps an append from rewriting the whole recording, or
 * a text.
 */
type StoredFile = { name: string; chunks: Uint8Array[] } | { name: string; text: string };

const sizeOf = (file: StoredFile) =>
  'text' in file
    ? new TextEncoder().encode(file.text).length
    : file.chunks.reduce((total, chunk) => total + chunk.length, 0);

function request<T>(open: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('IndexedDB request failed'));
  });
}

function openDatabase(indexedDb: IDBFactory): Promise<IDBDatabase> {
  const open = indexedDb.open(CAPTURE_DATABASE, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(FILES, { keyPath: 'name' });
  return request(open);
}

/** Whether the browser already keeps capture files in IndexedDB. */
export async function hasCaptureDatabase(indexedDb: IDBFactory | undefined): Promise<boolean> {
  if (!indexedDb) return false;
  try {
    if (typeof indexedDb.databases !== 'function') return false;
    return (await indexedDb.databases()).some(({ name }) => name === CAPTURE_DATABASE);
  } catch {
    return false;
  }
}

export async function openIndexedDbBackend(
  indexedDb: IDBFactory = globalThis.indexedDB,
): Promise<FileBackend> {
  const database = await openDatabase(indexedDb);
  /** Runs `work` in one transaction and resolves with its result once the transaction committed. */
  const transact = <T>(
    mode: IDBTransactionMode,
    work: (files: IDBObjectStore, done: (value: T) => void, fail: (error: Error) => void) => void,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      const transaction = database.transaction(FILES, mode);
      let result: T;
      let failure: Error | undefined;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () =>
        reject(failure ?? transaction.error ?? new Error('IndexedDB aborted'));
      work(
        transaction.objectStore(FILES),
        (value) => {
          result = value;
        },
        (error) => {
          failure = error;
          transaction.abort();
        },
      );
    });
  const get = (name: string) =>
    transact<StoredFile | undefined>('readonly', (files, done) => {
      const found = files.get(name) as IDBRequest<StoredFile | undefined>;
      found.onsuccess = () => done(found.result);
    });

  return {
    list: () =>
      transact<string[]>('readonly', (files, done) => {
        const keys = files.getAllKeys();
        keys.onsuccess = () => done(keys.result.map(String));
      }),
    size: async (name) => {
      const file = await get(name);
      return file ? sizeOf(file) : null;
    },
    append: (name, bytes) =>
      transact<undefined>('readwrite', (files, done, fail) => {
        const found = files.get(name) as IDBRequest<StoredFile | undefined>;
        found.onsuccess = () => {
          const file = found.result;
          if (file && 'text' in file) return fail(new Error(`${name} is a text file`));
          const chunks = file?.chunks ?? [];
          files.put({ name, chunks: bytes.length > 0 ? [...chunks, bytes.slice()] : chunks });
          done(undefined);
        };
      }),
    read: async (name, offset, length) => {
      const file = await get(name);
      if (!file) throw new Error(`No file ${name}`);
      if ('text' in file) return new TextEncoder().encode(file.text).slice(offset, offset + length);
      const end = offset + length;
      const out = new Uint8Array(Math.max(0, Math.min(end, sizeOf(file)) - offset));
      let start = 0;
      for (const chunk of file.chunks) {
        const from = Math.max(offset, start);
        const to = Math.min(end, start + chunk.length);
        if (from < to) out.set(chunk.subarray(from - start, to - start), from - offset);
        start += chunk.length;
        if (start >= end) break;
      }
      return out;
    },
    writeText: (name, text) =>
      transact<undefined>('readwrite', (files, done) => {
        files.put({ name, text });
        done(undefined);
      }),
    readText: async (name) => {
      const file = await get(name);
      if (!file) return null;
      if (!('text' in file)) throw new Error(`${name} is not a text file`);
      return file.text;
    },
    move: (from, to) =>
      transact<undefined>('readwrite', (files, done, fail) => {
        const found = files.get(from) as IDBRequest<StoredFile | undefined>;
        found.onsuccess = () => {
          if (!found.result) return fail(new Error(`No file ${from}`));
          files.put({ ...found.result, name: to });
          files.delete(from);
          done(undefined);
        };
      }),
    remove: (name) =>
      transact<undefined>('readwrite', (files, done) => {
        files.delete(name);
        done(undefined);
      }),
  };
}
