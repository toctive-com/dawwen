// SPDX-License-Identifier: AGPL-3.0-only
// The capture directory of a browser and of the desktop app (src/capture/backend.ts): OPFS where a page can write it,
// IndexedDB otherwise, and never a switch while files wait in the other. The OPFS is faked (opfs.ts); IndexedDB is
// fake-indexeddb.
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { chooseCaptureStorage, openCaptureBackend } from '../src/capture/backend.ts';
import { CAPTURE_DATABASE, openIndexedDbBackend } from '../src/capture/indexeddb.ts';
import { openOpfsBackend } from '../src/capture/opfs.ts';
import { CaptureFileStore, type FileBackend } from '../src/capture/store.ts';
import { FakeDirectoryHandle, installOpfs } from './opfs';

const ID = '0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

let restore: () => void = () => undefined;
const indexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
function useIndexedDb(factory: IDBFactory | undefined) {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
}
afterEach(() => {
  restore();
  if (indexedDb) Object.defineProperty(globalThis, 'indexedDB', indexedDb);
  else delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

/** The same checks for every web directory. */
const kinds: [string, () => Promise<FileBackend>][] = [
  [
    'OPFS with move (Chromium, Firefox)',
    () => {
      restore = installOpfs(new FakeDirectoryHandle(true));
      return openOpfsBackend();
    },
  ],
  [
    'OPFS without move (Safari)',
    () => {
      restore = installOpfs(new FakeDirectoryHandle(false));
      return openOpfsBackend();
    },
  ],
  ['IndexedDB', () => openIndexedDbBackend(new IDBFactory())],
];

describe.each(kinds)('%s', (_, open) => {
  test('the file operations', async () => {
    const backend = await open();
    expect(await backend.list()).toEqual([]);
    expect(await backend.size('x')).toBeNull();
    expect(await backend.readText('x')).toBeNull();
    await backend.append('x', new Uint8Array(0));
    expect(await backend.size('x')).toBe(0);
    await backend.append('x', new Uint8Array([1, 2, 3]));
    await backend.append('x', new Uint8Array([4, 5]));
    expect(await backend.size('x')).toBe(5);
    expect(await backend.read('x', 1, 3)).toEqual(new Uint8Array([2, 3, 4]));
    expect(await backend.read('x', 4, 10)).toEqual(new Uint8Array([5]));
    expect(await backend.read('x', 0, 5)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    await expect(backend.read('missing', 0, 1)).rejects.toThrow();
    await backend.writeText('t', 'أول');
    await backend.writeText('t', 'ثاني');
    expect(await backend.readText('t')).toBe('ثاني');
    expect(await backend.size('t')).toBe(new TextEncoder().encode('ثاني').length);
    await backend.writeText('u', 'new');
    await backend.move('u', 't');
    expect(await backend.readText('t')).toBe('new');
    await backend.move('x', 'y');
    expect(await backend.read('y', 0, 5)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    expect((await backend.list()).sort()).toEqual(['t', 'y']);
    await expect(backend.move('missing', 'z')).rejects.toThrow();
    await backend.remove('y');
    await backend.remove('y');
    expect(await backend.list()).toEqual(['t']);
  });

  test('a recording is stored with its hash, recovered after a crash, and read back', async () => {
    const store = new CaptureFileStore(await open());
    const audio = Uint8Array.from({ length: 4000 }, (_, i) => (i * 7) & 0xff);
    const writer = await store.startAudio(ID, 'audio/webm;codecs=opus');
    for (let at = 0; at < audio.length; at += 1000)
      await writer.append(audio.subarray(at, at + 1000));
    expect((await store.list())[0]?.partial?.bytes).toBe(4000);
    const recovered = await store.recoverPartial(ID);
    expect(recovered).toMatchObject({ name: `${ID}.webm`, bytes: 4000, sha256: sha(audio) });
    expect(await store.readAudio(ID, 3990, 100)).toEqual(audio.slice(3990));
    expect((await store.hashAudio(ID)).sha256).toBe(sha(audio));
  });
});

test('an OPFS append that fails leaves the file as it was', async () => {
  const root = new FakeDirectoryHandle(true);
  restore = installOpfs(root);
  const backend = await openOpfsBackend();
  await backend.append('x', new Uint8Array([1, 2]));
  (await root.getDirectoryHandle('captures')).failWrites = true;
  await expect(backend.append('x', new Uint8Array([3]))).rejects.toThrow('Quota exceeded');
  expect(await backend.read('x', 0, 10)).toEqual(new Uint8Array([1, 2]));
});

test('IndexedDB refuses to append bytes to a text file, and changes nothing', async () => {
  const backend = await openIndexedDbBackend(new IDBFactory());
  await backend.writeText('t', 'x');
  await expect(backend.append('t', new Uint8Array([1]))).rejects.toThrow('is a text file');
  expect(await backend.readText('t')).toBe('x');
  await backend.append('b', new Uint8Array([1]));
  await expect(backend.readText('b')).rejects.toThrow('is not a text file');
});

test('IndexedDB keeps the files in the database dawwen-captures', async () => {
  const factory = new IDBFactory();
  await (await openIndexedDbBackend(factory)).append('x', new Uint8Array([9]));
  expect((await factory.databases()).map(({ name }) => name)).toEqual([CAPTURE_DATABASE]);
  expect(await (await openIndexedDbBackend(factory)).read('x', 0, 1)).toEqual(new Uint8Array([9]));
});

describe('choosing the store', () => {
  test('OPFS where a page can write it', async () => {
    restore = installOpfs(new FakeDirectoryHandle(true));
    useIndexedDb(new IDBFactory());
    expect(await chooseCaptureStorage()).toBe('opfs');
  });

  test('IndexedDB without OPFS (WebKitGTK), or where the OPFS is refused (private windows)', async () => {
    restore = installOpfs(null);
    useIndexedDb(new IDBFactory());
    expect(await chooseCaptureStorage()).toBe('indexeddb');
    restore();
    restore = installOpfs(new FakeDirectoryHandle(true), { refuse: true });
    expect(await chooseCaptureStorage()).toBe('indexeddb');
  });

  test('files already in IndexedDB keep it there when the browser gains OPFS', async () => {
    const factory = new IDBFactory();
    useIndexedDb(factory);
    restore = installOpfs(null);
    const before = new CaptureFileStore(await openCaptureBackend());
    await (await before.startAudio(ID, 'audio/mp4')).finish();
    restore();
    restore = installOpfs(new FakeDirectoryHandle(true));
    expect(await chooseCaptureStorage()).toBe('indexeddb');
    expect(await new CaptureFileStore(await openCaptureBackend()).audio(ID)).not.toBeNull();
  });

  test('files already in OPFS keep it there, even next to a capture database', async () => {
    const root = new FakeDirectoryHandle(true);
    restore = installOpfs(root);
    const factory = new IDBFactory();
    useIndexedDb(factory);
    await openCaptureBackend();
    expect(root.directories.has('captures')).toBe(true);
    await openIndexedDbBackend(factory);
    expect(await chooseCaptureStorage()).toBe('opfs');
  });

  test('a browser without IndexedDB listing still gets a store', async () => {
    restore = installOpfs(null);
    useIndexedDb(undefined);
    expect(await chooseCaptureStorage()).toBe('indexeddb');
  });
});
