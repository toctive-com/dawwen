// SPDX-License-Identifier: AGPL-3.0-only
// The local capture file store of E1 F1.2 (src/capture/store.ts) on a directory in memory: atomic audio files,
// streaming sha256, sidecar manifests, and what a crash leaves behind. capture-files.native.test.ts and
// capture-files.web.test.ts run the same store on each platform's directory.
import { createHash } from 'node:crypto';
import type { Sidecar } from '../src/capture/sidecar';
import { CaptureFileStore, extensionOf } from '../src/capture/store';
import { memoryBackend } from './capture-backend';

const ID = '0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b';
const OTHER = '0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7c';
const sha = (...chunks: Uint8Array[]) => {
  const hash = createHash('sha256');
  for (const chunk of chunks) hash.update(chunk);
  return hash.digest('hex');
};
const chunk = (length: number, seed: number) =>
  Uint8Array.from({ length }, (_, i) => (i * seed + 3) & 0xff);

const sidecar = (overrides: Partial<Sidecar> = {}): Sidecar => ({
  id: ID,
  source: 'widget',
  kind: 'audio',
  workspace_hint_id: null,
  recorded_at: '2026-12-29T08:15:00.000+02:00',
  duration_ms: null,
  audio_mime: 'audio/mp4',
  has_external: false,
  part_roles: ['self'],
  ...overrides,
});

function setup() {
  const memory = memoryBackend();
  return { ...memory, store: new CaptureFileStore(memory.backend) };
}

describe('file names', () => {
  test.each([
    ['audio/mp4', 'm4a'],
    ['audio/x-m4a', 'm4a'],
    ['audio/webm;codecs=opus', 'webm'],
    ['Audio/WebM', 'webm'],
    ['audio/ogg', 'ogg'],
    ['audio/mpeg', 'mp3'],
    ['audio/wav', 'wav'],
  ])('%s is stored as .%s', (mime, extension) => {
    expect(extensionOf(mime)).toBe(extension);
  });

  test('a type that is not audio the app knows is refused', () => {
    expect(() => extensionOf('application/pdf')).toThrow('cannot be stored');
  });

  test('only a capture id can name a file, so no name reaches outside the directory', async () => {
    const { store } = setup();
    await expect(store.startAudio('../secrets', 'audio/mp4')).rejects.toThrow('not a capture id');
    await expect(store.readSidecar('x/y')).rejects.toThrow('not a capture id');
  });

  test('an id in capitals names the same files', async () => {
    const { store, files } = setup();
    const writer = await store.startAudio(ID.toUpperCase(), 'audio/mp4');
    await writer.finish();
    expect([...files.keys()]).toEqual([`${ID}.m4a`]);
    expect(await store.audio(ID.toUpperCase())).not.toBeNull();
  });
});

describe('recording', () => {
  test('chunks go to a .part file, and the audio appears under its name only when finished', async () => {
    const { store, files } = setup();
    const a = chunk(1000, 7);
    const b = chunk(70_001, 13);
    const writer = await store.startAudio(ID, 'audio/mp4');
    await writer.append(a);
    expect([...files.keys()]).toEqual([`${ID}.m4a.part`]);
    expect(await store.audio(ID)).toBeNull();
    await writer.append(b);
    expect(writer.bytes).toBe(a.length + b.length);

    const finished = await writer.finish();
    expect(finished).toEqual({
      captureId: ID,
      name: `${ID}.m4a`,
      mime: 'audio/mp4',
      bytes: a.length + b.length,
      sha256: sha(a, b),
    });
    expect([...files.keys()]).toEqual([`${ID}.m4a`]);
    expect(await store.audio(ID)).toEqual({
      captureId: ID,
      name: `${ID}.m4a`,
      mime: 'audio/mp4',
      bytes: a.length + b.length,
    });
  });

  test('appends that are not awaited are written in order', async () => {
    const { store } = setup();
    const writer = await store.startAudio(ID, 'audio/webm;codecs=opus');
    const chunks = [chunk(10, 1), chunk(20, 2), chunk(30, 3)];
    void Promise.all(chunks.map((piece) => writer.append(piece)));
    const finished = await writer.finish();
    expect(finished.sha256).toBe(sha(...chunks));
    expect(await store.readAudio(ID, 0, 60)).toEqual(
      Uint8Array.from([...chunks[0]!, ...chunks[1]!, ...chunks[2]!]),
    );
  });

  test('a chunk changed by the recorder after append is stored as it was', async () => {
    const { store } = setup();
    const writer = await store.startAudio(ID, 'audio/mp4');
    const buffer = chunk(16, 5);
    const original = buffer.slice();
    const appended = writer.append(buffer);
    buffer.fill(0);
    await appended;
    expect((await writer.finish()).sha256).toBe(sha(original));
  });

  test('a failed append rejects and leaves the file and the hash as they were', async () => {
    const { store, failNext } = setup();
    const writer = await store.startAudio(ID, 'audio/mp4');
    const kept = chunk(100, 3);
    await writer.append(kept);
    failNext('append');
    await expect(writer.append(chunk(50, 9))).rejects.toThrow('append failed');
    failNext(null);
    const finished = await writer.finish();
    expect(finished).toMatchObject({ bytes: 100, sha256: sha(kept) });
  });

  test('audio of a capture is never overwritten', async () => {
    const { store } = setup();
    const writer = await store.startAudio(ID, 'audio/mp4');
    await expect(store.startAudio(ID, 'audio/webm')).rejects.toThrow('already has audio');
    await writer.finish();
    await expect(store.startAudio(ID, 'audio/mp4')).rejects.toThrow('already has audio');
  });

  test('a finished or aborted recording takes no more chunks', async () => {
    const { store } = setup();
    const finished = await store.startAudio(ID, 'audio/mp4');
    await finished.finish();
    expect(() => finished.append(chunk(1, 1))).toThrow('is finished');
    expect(() => finished.finish()).toThrow('is finished');
    const aborted = await store.startAudio(OTHER, 'audio/mp4');
    await aborted.abort();
    expect(() => aborted.append(chunk(1, 1))).toThrow('is aborted');
    expect(() => aborted.abort()).toThrow('is aborted');
  });

  test('an aborted recording leaves no file', async () => {
    const { store, files } = setup();
    const writer = await store.startAudio(ID, 'audio/mp4');
    await writer.append(chunk(10, 1));
    await writer.abort();
    expect(files.size).toBe(0);
  });

  test('a failed rename keeps the recording in its .part file', async () => {
    const { store, files, failNext } = setup();
    const writer = await store.startAudio(ID, 'audio/mp4');
    await writer.append(chunk(10, 1));
    failNext('move');
    await expect(writer.finish()).rejects.toThrow('move failed');
    expect([...files.keys()]).toEqual([`${ID}.m4a.part`]);
  });

  test('a .part file whose size differs from what was written is not finished', async () => {
    const { store, files } = setup();
    const writer = await store.startAudio(ID, 'audio/mp4');
    await writer.append(chunk(10, 1));
    files.set(`${ID}.m4a.part`, chunk(4, 1));
    await expect(writer.finish()).rejects.toThrow('has 4 bytes, 10 were written');
    expect(await store.audio(ID)).toBeNull();
  });
});

describe('after a crash', () => {
  test('an interrupted recording is listed, and recovering it keeps what was written', async () => {
    const { store, files } = setup();
    const writer = await store.startAudio(ID, 'audio/webm');
    const written = chunk(3000, 11);
    await writer.append(written);
    // The app is killed here: the writer is never finished.
    expect(await store.list()).toEqual([
      {
        captureId: ID,
        audio: null,
        partial: { captureId: ID, name: `${ID}.webm.part`, mime: 'audio/webm', bytes: 3000 },
        hasSidecar: false,
      },
    ]);
    expect(await store.recoverPartial(ID)).toEqual({
      captureId: ID,
      name: `${ID}.webm`,
      mime: 'audio/webm',
      bytes: 3000,
      sha256: sha(written),
    });
    expect([...files.keys()]).toEqual([`${ID}.webm`]);
  });

  test('a recording killed before its first chunk is still listed, and recovers empty', async () => {
    const { store } = setup();
    await store.startAudio(ID, 'audio/mp4');
    expect((await store.list())[0]?.partial?.bytes).toBe(0);
    expect((await store.recoverPartial(ID)).sha256).toBe(sha());
  });

  test('there is nothing to recover without a .part file, or when the audio is finished', async () => {
    const { store } = setup();
    await expect(store.recoverPartial(ID)).rejects.toThrow('no unfinished recording');
    await (await store.startAudio(ID, 'audio/mp4')).finish();
    await expect(store.recoverPartial(ID)).rejects.toThrow('already has finished audio');
  });
});

describe('reading and deleting audio', () => {
  test('a range of the audio is read for an upload part, and the file hashes again to the same value', async () => {
    const { store } = setup();
    const writer = await store.startAudio(ID, 'audio/mp4');
    const audio = chunk(3 * 1024 * 1024 + 17, 29);
    await writer.append(audio);
    const { sha256 } = await writer.finish();
    expect(await store.readAudio(ID, 1024 * 1024, 10)).toEqual(
      audio.slice(1024 * 1024, 1024 * 1024 + 10),
    );
    expect((await store.hashAudio(ID)).sha256).toBe(sha256);
  });

  test('a capture without audio has nothing to read or hash', async () => {
    const { store } = setup();
    await expect(store.readAudio(ID, 0, 1)).rejects.toThrow('has no audio');
    await expect(store.hashAudio(ID)).rejects.toThrow('has no audio');
  });

  test('deleting audio removes the finished file and an unfinished one, and nothing of another capture', async () => {
    const { store, files } = setup();
    await (await store.startAudio(ID, 'audio/mp4')).finish();
    await store.startAudio(OTHER, 'audio/mp4');
    files.set(`${ID}.m4a.part`, chunk(1, 1));
    await store.removeAudio(ID);
    expect([...files.keys()]).toEqual([`${OTHER}.m4a.part`]);
  });
});

describe('sidecar manifest', () => {
  test('is written at record start and completed at stop', async () => {
    const { store, files } = setup();
    await store.writeSidecar(sidecar());
    expect(await store.readSidecar(ID)).toEqual(sidecar());
    await store.writeSidecar(sidecar({ duration_ms: 42_000 }));
    expect(await store.readSidecar(ID)).toEqual(sidecar({ duration_ms: 42_000 }));
    expect([...files.keys()]).toEqual([`${ID}.json`]);
  });

  test('a manifest that breaks the contract is refused before anything is written', async () => {
    const { store, files } = setup();
    await expect(
      store.writeSidecar({ ...sidecar(), source: 'telegram' } as unknown as Sidecar),
    ).rejects.toThrow();
    await expect(
      store.writeSidecar({ ...sidecar(), extra: true } as unknown as Sidecar),
    ).rejects.toThrow();
    expect(files.size).toBe(0);
  });

  test('a new version written but not yet put in place is read when complete', async () => {
    const { store, failNext } = setup();
    await store.writeSidecar(sidecar());
    failNext('move');
    await expect(store.writeSidecar(sidecar({ duration_ms: 5000 }))).rejects.toThrow();
    // Before the rename: the old version is still the sidecar.
    expect(await store.readSidecar(ID)).toEqual(sidecar());
    failNext(null);
    await store.removeSidecar(ID);
    failNext('move');
    await expect(store.writeSidecar(sidecar({ duration_ms: 5000 }))).rejects.toThrow();
    // The rename removed the old version and stopped: the complete new one is found.
    expect(await store.readSidecar(ID)).toEqual(sidecar({ duration_ms: 5000 }));
  });

  test('a damaged sidecar reads as missing', async () => {
    const { store, files } = setup();
    files.set(`${ID}.json`, '{"id": "');
    expect(await store.readSidecar(ID)).toBeNull();
    files.set(`${ID}.json`, JSON.stringify({ id: ID }));
    expect(await store.readSidecar(ID)).toBeNull();
  });

  test('removing the sidecar removes a half-written version too', async () => {
    const { store, files } = setup();
    files.set(`${ID}.json.tmp`, '{');
    await store.writeSidecar(sidecar());
    files.set(`${ID}.json.tmp`, '{');
    await store.removeSidecar(ID);
    expect(files.size).toBe(0);
    expect(await store.readSidecar(ID)).toBeNull();
  });
});

describe('listing', () => {
  test('lists each capture once with its audio and sidecar, and ignores other files', async () => {
    const { store, files } = setup();
    await store.writeSidecar(sidecar());
    await (await store.startAudio(ID, 'audio/mp4')).finish();
    await store.writeSidecar(sidecar({ id: OTHER }));
    files.set('notes.txt', 'x');
    files.set(`${ID}.pdf`, chunk(1, 1));
    files.set('not-a-uuid-but-36-characters-long-xx.m4a', chunk(1, 1));
    files.set(`${OTHER}.m4a.tmp`, chunk(1, 1));
    const listed = await store.list();
    expect(listed).toHaveLength(2);
    expect(listed).toEqual(
      expect.arrayContaining([
        {
          captureId: ID,
          audio: { captureId: ID, name: `${ID}.m4a`, mime: 'audio/mp4', bytes: 0 },
          partial: null,
          hasSidecar: true,
        },
        { captureId: OTHER, audio: null, partial: null, hasSidecar: true },
      ]),
    );
  });

  test('an empty directory lists nothing', async () => {
    expect(await setup().store.list()).toEqual([]);
  });
});
