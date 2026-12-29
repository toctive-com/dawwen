// SPDX-License-Identifier: AGPL-3.0-only
// A capture directory in memory (src/capture/store.ts `FileBackend`), with a switch that makes the next operations
// fail, as a full disk or a killed app would.
import type { FileBackend } from '../src/capture/store';

export function memoryBackend() {
  const files = new Map<string, Uint8Array | string>();
  let failing: string | null = null;
  const check = (operation: string) => {
    if (failing === operation) throw new Error(`${operation} failed`);
  };
  const backend: FileBackend = {
    list: () => Promise.resolve([...files.keys()]),
    size: (name) => {
      const file = files.get(name);
      if (file === undefined) return Promise.resolve(null);
      return Promise.resolve(
        typeof file === 'string' ? new TextEncoder().encode(file).length : file.length,
      );
    },
    append: (name, bytes) => {
      check('append');
      const before = files.get(name) ?? new Uint8Array(0);
      if (typeof before === 'string') throw new Error(`${name} is text`);
      const joined = new Uint8Array(before.length + bytes.length);
      joined.set(before);
      joined.set(bytes, before.length);
      files.set(name, joined);
      return Promise.resolve();
    },
    read: (name, offset, length) => {
      const file = files.get(name);
      if (file === undefined) throw new Error(`no file ${name}`);
      const bytes = typeof file === 'string' ? new TextEncoder().encode(file) : file;
      return Promise.resolve(bytes.slice(offset, offset + length));
    },
    writeText: (name, text) => {
      check('writeText');
      files.set(name, text);
      return Promise.resolve();
    },
    readText: (name) => {
      const file = files.get(name);
      if (file === undefined) return Promise.resolve(null);
      return Promise.resolve(typeof file === 'string' ? file : new TextDecoder().decode(file));
    },
    move: (from, to) => {
      check('move');
      const file = files.get(from);
      if (file === undefined) throw new Error(`no file ${from}`);
      files.delete(from);
      files.set(to, file);
      return Promise.resolve();
    },
    remove: (name) => {
      files.delete(name);
      return Promise.resolve();
    },
  };
  return {
    backend,
    files,
    failNext: (operation: 'append' | 'writeText' | 'move' | null) => {
      failing = operation;
    },
  };
}
