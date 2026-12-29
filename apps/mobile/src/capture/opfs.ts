// SPDX-License-Identifier: AGPL-3.0-only
// The capture directory in the origin private file system (E1 F1.2 "Local file store"): the folder `captures` at the
// root of the origin's OPFS, in browsers and in the desktop app's web view. backend.ts chooses it.
import type { FileBackend } from './store';

export const OPFS_DIRECTORY = 'captures';

const isNotFound = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotFoundError';

/** Whether this browser can write files of its OPFS from a page (Safari only from a worker, before 26). */
export async function hasWritableOpfs(): Promise<boolean> {
  if (
    typeof globalThis.FileSystemFileHandle === 'undefined' ||
    typeof FileSystemFileHandle.prototype.createWritable !== 'function'
  )
    return false;
  try {
    // Refused in private windows of Firefox and Safari.
    await globalThis.navigator.storage.getDirectory();
    return true;
  } catch {
    return false;
  }
}

/** Whether the OPFS already holds the capture directory. */
export async function hasOpfsDirectory(): Promise<boolean> {
  try {
    const root = await globalThis.navigator.storage.getDirectory();
    await root.getDirectoryHandle(OPFS_DIRECTORY);
    return true;
  } catch {
    return false;
  }
}

/** A move that keeps the handle; Chromium and Firefox have it, Safari does not (yet). */
type MovableHandle = FileSystemFileHandle & { move?: (name: string) => Promise<void> };

export async function openOpfsBackend(): Promise<FileBackend> {
  const root = await globalThis.navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(OPFS_DIRECTORY, { create: true });
  const find = async (name: string): Promise<File | null> => {
    try {
      return await (await directory.getFileHandle(name)).getFile();
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  };
  // A writable stream writes a copy and puts it in place when it closes, so every call is all or nothing.
  const write = async (
    name: string,
    data: Blob | Uint8Array<ArrayBuffer>,
    position: number | null,
  ) => {
    const handle = await directory.getFileHandle(name, { create: true });
    const stream = await handle.createWritable({ keepExistingData: position !== null });
    try {
      await stream.write(
        position === null ? data : { type: 'write', position, data: data as BufferSource },
      );
      await stream.close();
    } catch (error) {
      await stream.abort();
      throw error;
    }
  };
  const remove = async (name: string) => {
    try {
      await directory.removeEntry(name);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  };
  return {
    list: async () => {
      const names: string[] = [];
      for await (const [name, handle] of directory.entries())
        if (handle.kind === 'file') names.push(name);
      return names;
    },
    size: async (name) => (await find(name))?.size ?? null,
    append: async (name, bytes) => {
      const size = (await find(name))?.size ?? 0;
      await write(name, bytes.slice(), size);
    },
    read: async (name, offset, length) => {
      const file = await find(name);
      if (!file) throw new Error(`No file ${name}`);
      return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
    },
    writeText: (name, text) => write(name, new Blob([text]), null),
    readText: async (name) => (await find(name))?.text() ?? null,
    move: async (from, to) => {
      const handle: MovableHandle = await directory.getFileHandle(from);
      if (typeof handle.move === 'function') {
        await remove(to);
        await handle.move(to);
        return;
      }
      await write(to, await handle.getFile(), null);
      await remove(from);
    },
    remove,
  };
}
