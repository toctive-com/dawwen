// SPDX-License-Identifier: AGPL-3.0-only
// The local capture file store (E1 F1.2 "Local file store", 02-architecture §3.5 step 2): the audio of every capture
// and its sidecar manifest are saved on the device before any network call, and stay until the deletion policy
// (T1.2-06) removes them. One logic for every platform over a small set of file operations (`FileBackend`):
// - phones: `documentDirectory/captures/`, excluded from backups, iOS protection class that allows locked writes
//   (backend.native.ts);
// - browsers and the desktop app: the origin private file system, or IndexedDB where there is none (backend.ts).
//
// Files of one capture in the directory:
// - `<id>.<ext>`: the finished audio. It appears in one step (rename), so a file with this name is always complete.
// - `<id>.<ext>.part`: a recording in progress. Each chunk is appended as it arrives, so a crash loses at most the
//   last chunk; `recoverPartial` finishes what a crash left behind.
// - `<id>.json`: the sidecar manifest (sidecar.ts). `<id>.json.tmp` is its next version while it is written.
import { z } from 'zod';
import { Sha256 } from './sha256';
import { type Sidecar, sidecarSchema } from './sidecar';

/**
 * The file operations a platform provides, on flat names inside the capture directory. Every name is made by this
 * module, so a backend never sees a path separator.
 */
export interface FileBackend {
  /** The names of the files in the directory, in any order. */
  list(): Promise<string[]>;
  /** The size in bytes, or `null` when there is no such file. */
  size(name: string): Promise<number | null>;
  /** Adds `bytes` at the end, creating the file when there is none. Durable when it resolves. */
  append(name: string, bytes: Uint8Array): Promise<void>;
  /** Up to `length` bytes from `offset`; fewer at the end of the file. */
  read(name: string, offset: number, length: number): Promise<Uint8Array>;
  /** Creates or replaces a small text file (not in one step: `CaptureFileStore` renames it into place). */
  writeText(name: string, text: string): Promise<void>;
  /** A text file as UTF-8, or `null` when there is none. */
  readText(name: string): Promise<string | null>;
  /** Gives `from` the name `to`, replacing a file `to`. */
  move(from: string, to: string): Promise<void>;
  /** Deletes the file; nothing happens when there is none. */
  remove(name: string): Promise<void>;
}

/** The kinds of audio the app records or receives, by file extension (02-architecture §3.5 step 1). */
const EXTENSIONS = {
  m4a: 'audio/mp4',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
} as const;
type Extension = keyof typeof EXTENSIONS;

const MIME_EXTENSION = new Map<string, Extension>([
  ...Object.entries(EXTENSIONS).map(([extension, mime]) => [mime, extension as Extension] as const),
  ['audio/x-m4a', 'm4a'],
  ['audio/aac', 'm4a'],
  ['audio/opus', 'ogg'],
  ['audio/x-wav', 'wav'],
]);

/** The file extension for a MIME type such as `audio/webm;codecs=opus`. */
export function extensionOf(mime: string): Extension {
  const extension = MIME_EXTENSION.get(mime.split(';')[0]!.trim().toLowerCase());
  if (!extension) throw new Error(`Audio of type ${mime} cannot be stored`);
  return extension;
}

const PART = '.part';
const TMP = '.tmp';
const SIDECAR = '.json';
/** 1 MiB: what is read at a time to hash a file. */
const READ_CHUNK = 1 << 20;

const captureIdSchema = z.uuid();
const NAME = /^([0-9a-f-]{36})\.([a-z0-9]+)(\.part|\.tmp)?$/;

function checkId(captureId: string): string {
  if (!captureIdSchema.safeParse(captureId).success)
    throw new Error(`${captureId} is not a capture id`);
  return captureId.toLowerCase();
}

/** A finished audio file. */
export interface StoredAudio {
  captureId: string;
  /** The file's name in the capture directory, for the `local_uploads.path` column (T1.2-04). */
  name: string;
  mime: string;
  bytes: number;
}

export interface HashedAudio extends StoredAudio {
  /** Lowercase hex, as `capture.create` and `/uploaded` send it. */
  sha256: string;
}

/** What the directory holds for one capture; the startup reconciler (T1.2-05) works from this. */
export interface CaptureFiles {
  captureId: string;
  /** The finished audio, if any. */
  audio: StoredAudio | null;
  /** A recording that did not finish (the app was closed or crashed while recording). */
  partial: StoredAudio | null;
  hasSidecar: boolean;
}

/** A recording being written. Chunks are appended in order; one at a time is enough, they are queued. */
export interface AudioWriter {
  readonly captureId: string;
  /** Bytes appended so far. */
  readonly bytes: number;
  append(chunk: Uint8Array): Promise<void>;
  /** Makes the file complete under its final name, and returns its size and hash. */
  finish(): Promise<HashedAudio>;
  /** Drops the recording (the owner discarded it before saving). */
  abort(): Promise<void>;
}

export class CaptureFileStore {
  constructor(private readonly files: FileBackend) {}

  /**
   * Starts the audio file of a new capture. Fails when the capture already has audio, finished or not: a file of a
   * capture is never overwritten, it may be the only copy.
   */
  async startAudio(captureId: string, mime: string): Promise<AudioWriter> {
    const id = checkId(captureId);
    const extension = extensionOf(mime);
    const existing = await this.filesOf(id);
    if (existing.audio || existing.partial) throw new Error(`Capture ${id} already has audio`);
    const final = `${id}.${extension}`;
    const partial = final + PART;
    const hash = new Sha256();
    let bytes = 0;
    let queue = Promise.resolve();
    let state: 'open' | 'finished' | 'aborted' = 'open';
    const files = this.files;
    const checkOpen = () => {
      if (state !== 'open') throw new Error(`The recording of ${id} is ${state}`);
    };
    const enqueue = <T>(step: () => Promise<T>): Promise<T> => {
      const next = queue.then(step);
      queue = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    };
    // The file exists from the start, so a crash before the first chunk still leaves a trace of the capture.
    await files.append(partial, new Uint8Array(0));
    return {
      captureId: id,
      get bytes() {
        return bytes;
      },
      append: (chunk) => {
        checkOpen();
        const copy = chunk.slice();
        return enqueue(async () => {
          await files.append(partial, copy);
          hash.update(copy);
          bytes += copy.length;
        });
      },
      finish: () => {
        checkOpen();
        state = 'finished';
        return enqueue(async () => {
          const written = await files.size(partial);
          if (written !== bytes)
            throw new Error(`The recording of ${id} has ${written} bytes, ${bytes} were written`);
          await files.move(partial, final);
          return {
            captureId: id,
            name: final,
            mime: EXTENSIONS[extension],
            bytes,
            sha256: hash.hex(),
          };
        });
      },
      abort: () => {
        checkOpen();
        state = 'aborted';
        return enqueue(() => files.remove(partial));
      },
    };
  }

  /** The finished audio of a capture, or `null`. */
  async audio(captureId: string): Promise<StoredAudio | null> {
    return (await this.filesOf(checkId(captureId))).audio;
  }

  /** Bytes of the finished audio, for an upload part (T1.2-04). */
  async readAudio(captureId: string, offset: number, length: number): Promise<Uint8Array> {
    const audio = await this.requireAudio(captureId);
    return this.files.read(audio.name, offset, length);
  }

  /** Hashes the finished audio again, reading it piece by piece (a checksum mismatch, a reconciled file). */
  async hashAudio(captureId: string): Promise<HashedAudio> {
    const audio = await this.requireAudio(captureId);
    return { ...audio, sha256: await this.hashFile(audio.name, audio.bytes) };
  }

  /**
   * Finishes a recording that a crash or a kill interrupted: what was written is kept under the final name. The
   * reconciler (T1.2-05) then creates the capture from its sidecar.
   */
  async recoverPartial(captureId: string): Promise<HashedAudio> {
    const id = checkId(captureId);
    const { audio, partial } = await this.filesOf(id);
    if (audio) throw new Error(`Capture ${id} already has finished audio`);
    if (!partial) throw new Error(`Capture ${id} has no unfinished recording`);
    const sha256 = await this.hashFile(partial.name, partial.bytes);
    const name = partial.name.slice(0, -PART.length);
    await this.files.move(partial.name, name);
    return { ...partial, name, sha256 };
  }

  /** Deletes the audio of a capture, finished or not. The deletion policy (T1.2-06) decides when. */
  async removeAudio(captureId: string): Promise<void> {
    const { audio, partial } = await this.filesOf(checkId(captureId));
    for (const file of [audio, partial]) if (file) await this.files.remove(file.name);
  }

  /** Writes the sidecar in one step: a reader sees the old version or the new one, never a mix. */
  async writeSidecar(sidecar: Sidecar): Promise<void> {
    const parsed = sidecarSchema.parse(sidecar);
    const name = checkId(parsed.id) + SIDECAR;
    await this.files.writeText(name + TMP, JSON.stringify(parsed));
    await this.files.move(name + TMP, name);
  }

  /**
   * The sidecar of a capture, or `null`. When the app stopped between writing a new version and putting it in place,
   * the new version is used if it is complete.
   */
  async readSidecar(captureId: string): Promise<Sidecar | null> {
    const name = checkId(captureId) + SIDECAR;
    return (await this.parseSidecar(name)) ?? (await this.parseSidecar(name + TMP));
  }

  async removeSidecar(captureId: string): Promise<void> {
    const name = checkId(captureId) + SIDECAR;
    await this.files.remove(name);
    await this.files.remove(name + TMP);
  }

  /** Every capture that has a file in the directory, finished, unfinished or a sidecar only. */
  list(): Promise<CaptureFiles[]> {
    return this.scan();
  }

  private async scan(only?: string): Promise<CaptureFiles[]> {
    const byId = new Map<string, CaptureFiles>();
    for (const name of await this.files.list()) {
      const match = NAME.exec(name);
      if (!match) continue;
      const [, id, extension, suffix] = match as unknown as [string, string, string, string?];
      if ((only !== undefined && id !== only) || !captureIdSchema.safeParse(id).success) continue;
      const entry = byId.get(id) ?? {
        captureId: id,
        audio: null,
        partial: null,
        hasSidecar: false,
      };
      byId.set(id, entry);
      if (extension === 'json') {
        if (suffix !== PART) entry.hasSidecar = true;
        continue;
      }
      if (!(extension in EXTENSIONS) || suffix === TMP) continue;
      const bytes = await this.files.size(name);
      if (bytes === null) continue;
      const file = { captureId: id, name, mime: EXTENSIONS[extension as Extension], bytes };
      if (suffix === PART) entry.partial = file;
      else entry.audio = file;
    }
    return [...byId.values()].filter((entry) => entry.audio || entry.partial || entry.hasSidecar);
  }

  private async filesOf(id: string): Promise<CaptureFiles> {
    const [found] = await this.scan(id);
    return found ?? { captureId: id, audio: null, partial: null, hasSidecar: false };
  }

  private async requireAudio(captureId: string): Promise<StoredAudio> {
    const audio = await this.audio(captureId);
    if (!audio) throw new Error(`Capture ${captureId} has no audio`);
    return audio;
  }

  private async hashFile(name: string, size: number): Promise<string> {
    const hash = new Sha256();
    for (let offset = 0; offset < size; offset += READ_CHUNK) {
      const chunk = await this.files.read(name, offset, Math.min(READ_CHUNK, size - offset));
      if (chunk.length === 0) throw new Error(`${name} ended before ${size} bytes`);
      hash.update(chunk);
    }
    return hash.hex();
  }

  private async parseSidecar(name: string): Promise<Sidecar | null> {
    const text = await this.files.readText(name);
    if (text === null) return null;
    try {
      return sidecarSchema.parse(JSON.parse(text));
    } catch {
      return null;
    }
  }
}
