// SPDX-License-Identifier: AGPL-3.0-only
// The worker side of the file spool (02-architecture §8.1.2 item 2; layout in packages/core/src/media/spool.ts). The
// worker never opens a file from outside itself: it hands it to the `sandbox` container and takes back only outputs that
// pass the checks below. Everything in `out/` was written by the sandbox, which opened hostile files, so this side
// trusts none of it: names come from a fixed list, every file is opened without following links, must be a regular file
// of the size the result states and within the cap, and must start like its type.
import { randomUUID } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import {
  chmod,
  type FileHandle,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  type AudioMeta,
  claimMarkerName,
  type ImageMeta,
  MEDIA_REJECTED,
  type MimeMeta,
  parsedMailSchema,
  type RejectionReason,
  resultDeadlineSeconds,
  SANDBOX_OUTPUTS,
  type SandboxLane,
  type SandboxOutput,
  type SandboxRequest,
  sandboxRequestSchema,
  sandboxResultSchema,
  SPOOL_FILES,
  SPOOL_MODES,
} from '@dawwen/core';

/** Why a job ended without outputs: the sandbox's reason, or `invalid_result` when its answer failed a check here. */
export type MediaRejectionReason = RejectionReason | 'invalid_result';

/** A refused file. The capture ends `failed` with `E_MEDIA_REJECTED`; the original stays and Retry is offered. */
export class MediaRejectedError extends Error {
  readonly code = MEDIA_REJECTED;
  constructor(
    readonly reason: MediaRejectionReason,
    readonly job: string,
  ) {
    super(`${MEDIA_REJECTED}: ${reason}`);
    this.name = 'MediaRejectedError';
  }
}

/**
 * What the capture pipeline (M1, 02 §6.2 `normalize`) writes when the sandbox refuses a file: `processing_state` and
 * `failure_code` of `captures`, and the two promises of F0.6 AC 10.
 */
export function captureFailure(error: MediaRejectedError) {
  return {
    processing_state: 'failed',
    failure_code: error.code,
    /** The original upload is never deleted because of a refusal. */
    keepOriginal: true,
    /** The person can try again, for example after an update that accepts the format. */
    retryable: true,
  } as const;
}

/** An output that passed every check. `open` checks it again and returns the only handle to upload from. */
export interface VerifiedOutput extends SandboxOutput {
  open(): Promise<FileHandle>;
}

export type SandboxOutcome =
  | {
      ok: true;
      job: string;
      op: SandboxRequest['op'];
      outputs: VerifiedOutput[];
      meta: AudioMeta | ImageMeta | MimeMeta;
      /** Deletes `out/<job>/` and frees the lane; call it after the upload. */
      release: () => Promise<void>;
    }
  | { ok: false; job: string; error: MediaRejectedError };

export interface SpoolClientOptions {
  /** Holds `short/` and `long/`, each with `in/` and `out/`. */
  spoolDir: string;
  pollMs?: number;
  /** How long a job may wait for the sandbox to start it, behind other jobs of its lane. */
  claimTimeoutMs?: number;
  /** For tests; seconds the sandbox has once it started a job. Defaults to `resultDeadlineSeconds` of the request. */
  deadlineMs?: (request: SandboxRequest) => number;
  /** How long an accepted job keeps its lane when `release` is never called. */
  holdMs?: number;
}

export interface RunOptions {
  lane: SandboxLane;
  request: SandboxRequest;
  /** The file, straight from the object store: it is written to the spool, never opened here. */
  input: Readable | AsyncIterable<Uint8Array>;
  signal?: AbortSignal;
}

const RESULT_MAX_BYTES = 64 * 1024;
/** Files the sandbox writes and the worker reads back in full. */
const MAIL_MAX_BYTES = 4 * 1024 * 1024;
/** `in/` and `out/` entries older than this belong to no running job. */
export const STALE_AFTER_MS = 60 * 60 * 1000;

const isMissing = (error: unknown) => (error as { code?: string }).code === 'ENOENT';

/** The first bytes each type must start with. */
export function hasSignature(type: SandboxOutput['type'], head: Uint8Array): boolean {
  const text = (start: number, end: number) =>
    Buffer.from(head.subarray(start, end)).toString('latin1');
  switch (type) {
    case 'audio/ogg':
      // An Ogg page whose first packet is an Opus header.
      return text(0, 4) === 'OggS' && text(28, 36) === 'OpusHead';
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'application/json':
      return head[0] === 0x7b;
    case 'application/octet-stream':
      return true;
  }
}

/** The type the worker expects for an output name, whatever the result says. */
export function typeOf(op: SandboxRequest['op'], name: string): SandboxOutput['type'] | null {
  const allowed = SANDBOX_OUTPUTS[op];
  if (!allowed.name.test(name)) return null;
  if (allowed.type !== null) return allowed.type;
  return name === 'message.json' ? 'application/json' : 'application/octet-stream';
}

const REQUIRED: Record<SandboxRequest['op'], string> = {
  'audio.normalize': 'normalized.opus',
  'image.reencode': 'image.jpg',
  'mime.parse': 'message.json',
};

export class SpoolClient {
  readonly #spoolDir: string;
  readonly #pollMs: number;
  readonly #claimTimeoutMs: number;
  readonly #deadlineMs: (request: SandboxRequest) => number;
  readonly #holdMs: number;
  /** The end of the last job handed to each lane. */
  readonly #lanes = new Map<SandboxLane, Promise<void>>();

  constructor(options: SpoolClientOptions) {
    this.#spoolDir = options.spoolDir;
    this.#pollMs = options.pollMs ?? 200;
    this.#claimTimeoutMs = options.claimTimeoutMs ?? 15 * 60 * 1000;
    this.#deadlineMs = options.deadlineMs ?? ((request) => resultDeadlineSeconds(request) * 1000);
    this.#holdMs = options.holdMs ?? 15 * 60 * 1000;
  }

  /** Hands one file to the sandbox and waits for its answer. Never throws for a refused file: it returns `ok: false`. */
  async run(options: RunOptions): Promise<SandboxOutcome> {
    const request = sandboxRequestSchema.parse(options.request);
    // One job per lane in the spool, from submission until its outputs are released: a decoder taken over by its file
    // then finds no other file to read, and the sandbox has ended it before the next job is written (docs/sandbox.md).
    const free = await this.#acquire(options.lane);
    let outcome: SandboxOutcome;
    try {
      options.signal?.throwIfAborted();
      outcome = await this.#run(options, request);
    } catch (error) {
      free();
      throw error;
    }
    if (!outcome.ok) {
      free();
      return outcome;
    }
    const release = outcome.release;
    return {
      ...outcome,
      release: async () => {
        try {
          await release();
        } finally {
          free();
        }
      },
    };
  }

  /** Waits for the lane; returns the function that frees it, which also runs on its own after `holdMs`. */
  async #acquire(lane: SandboxLane): Promise<() => void> {
    const previous = this.#lanes.get(lane) ?? Promise.resolve();
    let resolve!: () => void;
    const mine = new Promise<void>((done) => {
      resolve = done;
    });
    this.#lanes.set(
      lane,
      previous.then(() => mine),
    );
    await previous;
    const timer = setTimeout(resolve, this.#holdMs);
    timer.unref();
    return () => {
      clearTimeout(timer);
      resolve();
    };
  }

  async #run(options: RunOptions, request: SandboxRequest): Promise<SandboxOutcome> {
    const job = randomUUID();
    const lane = join(this.#spoolDir, options.lane);
    // The sandbox writes in out/: the directories must be the real ones, not links into the worker.
    for (const side of ['in', 'out']) {
      const entry = await lstat(join(lane, side));
      if (!entry.isDirectory())
        throw new Error(`The spool directory ${side}/ of ${options.lane} is not a directory`);
    }
    const reject = (reason: MediaRejectionReason): SandboxOutcome => ({
      ok: false,
      job,
      error: new MediaRejectedError(reason, job),
    });

    // Built under a name that is not a job id, then renamed: the sandbox sees the whole job or none of it. The sandbox
    // reads it through the group and can change none of it, whatever the umask (docs/sandbox.md).
    const draft = join(lane, 'in', `${job}.tmp`);
    const jobIn = join(lane, 'in', job);
    await mkdir(draft, { mode: SPOOL_MODES.inDir });
    try {
      await chmod(draft, SPOOL_MODES.inDir);
      const input = join(draft, SPOOL_FILES.input);
      const written = await this.#writeInput(input, options.input, request.limits.input_bytes);
      if (!written) {
        await rm(draft, { recursive: true, force: true });
        return reject('input_too_large');
      }
      const requestFile = join(draft, SPOOL_FILES.request);
      await writeFile(requestFile, JSON.stringify(request), {
        flag: 'wx',
        mode: SPOOL_MODES.inFile,
      });
      for (const file of [input, requestFile]) await chmod(file, SPOOL_MODES.inFile);
      await rename(draft, jobIn);
    } catch (error) {
      await rm(draft, { recursive: true, force: true });
      throw error;
    }

    const outDir = join(lane, 'out', job);
    const marker = join(lane, 'out', claimMarkerName(job));
    const answer = await this.#wait(marker, outDir, request, options.signal);
    // The input is deleted once the sandbox answered or the job was withdrawn (02 §8.1.2 item 2). Only the worker can:
    // in/ is its own.
    await rm(jobIn, { recursive: true, force: true });
    if (answer === 'aborted' || answer === 'timeout') {
      // The sandbox may still be on it; its late answer is swept with the rest (`sweep`).
      if (answer === 'aborted') throw options.signal?.reason ?? new Error('aborted');
      return reject('timeout');
    }
    const clear = async () => {
      await rm(outDir, { recursive: true, force: true });
      // Normally gone already; left behind if the sandbox stopped between its result and the marker.
      await rm(marker, { force: true });
    };
    try {
      return await this.#accept(job, outDir, request, clear);
    } catch (error) {
      await clear();
      if (error instanceof MediaRejectedError) return { ok: false, job, error };
      throw error;
    }
  }

  /** Removes jobs and answers that no running job waits for, such as those of a worker that stopped. */
  async sweep(now = Date.now()): Promise<number> {
    let removed = 0;
    for (const lane of ['short', 'long']) {
      for (const side of ['in', 'out']) {
        const directory = join(this.#spoolDir, lane, side);
        const names = await readdir(directory).catch((error: unknown) => {
          if (isMissing(error)) return [];
          throw error;
        });
        for (const name of names) {
          const entry = await lstat(join(directory, name)).catch(() => null);
          if (entry !== null && now - entry.mtimeMs > STALE_AFTER_MS) {
            await rm(join(directory, name), { recursive: true, force: true });
            removed += 1;
          }
        }
      }
    }
    return removed;
  }

  /** Copies the input into the spool; false when it is larger than the request allows. */
  async #writeInput(path: string, input: RunOptions['input'], max: number): Promise<boolean> {
    let bytes = 0;
    let tooLarge = false;
    async function* counted(source: RunOptions['input']) {
      for await (const chunk of source) {
        bytes += (chunk as Uint8Array).byteLength;
        if (bytes > max) {
          tooLarge = true;
          return;
        }
        yield chunk;
      }
    }
    await pipeline(
      counted(input),
      createWriteStream(path, { flags: 'wx', mode: SPOOL_MODES.inFile }),
    );
    return !tooLarge;
  }

  async #wait(
    marker: string,
    outDir: string,
    request: SandboxRequest,
    signal: AbortSignal | undefined,
  ): Promise<'result' | 'timeout' | 'aborted'> {
    const result = join(outDir, SPOOL_FILES.result);
    const submitted = Date.now();
    let claimed: number | null = null;
    for (;;) {
      if (signal?.aborted) return 'aborted';
      if (await exists(result)) return 'result';
      const now = Date.now();
      if (claimed === null) {
        // The sandbox removes its marker only after the result, which was looked for first.
        if (await exists(marker)) claimed = now;
        else if (now - submitted > this.#claimTimeoutMs) return 'timeout';
      }
      if (claimed !== null && now - claimed > this.#deadlineMs(request)) return 'timeout';
      await sleep(this.#pollMs, undefined, { signal }).catch(() => undefined);
    }
  }

  async #accept(
    job: string,
    outDir: string,
    request: SandboxRequest,
    clear: () => Promise<void>,
  ): Promise<SandboxOutcome> {
    const invalid = () => new MediaRejectedError('invalid_result', job);
    // out/<job> must be the directory it claims to be, not a link to somewhere else.
    const directory = await lstat(outDir);
    if (!directory.isDirectory()) throw invalid();
    const expectedDir = join(await realpath(join(outDir, '..')), job);

    const text = await readVerified(
      join(expectedDir, SPOOL_FILES.result),
      RESULT_MAX_BYTES,
      null,
    ).catch(() => {
      throw invalid();
    });
    let parsed;
    try {
      parsed = sandboxResultSchema.parse(JSON.parse(text.toString('utf8')));
    } catch {
      throw invalid();
    }
    if (parsed.job !== job) throw invalid();
    if (parsed.status === 'rejected') throw new MediaRejectedError(parsed.reason, job);
    if (parsed.op !== request.op) throw invalid();

    const names = parsed.outputs.map(({ name }) => name);
    if (new Set(names).size !== names.length || !names.includes(REQUIRED[request.op]))
      throw invalid();
    let total = 0;
    const outputs: VerifiedOutput[] = [];
    for (const output of parsed.outputs) {
      const type = typeOf(request.op, output.name);
      if (type === null || type !== output.type) throw invalid();
      total += output.bytes;
      if (total > request.limits.output_bytes) throw invalid();
      const path = join(expectedDir, output.name);
      const verify = () => openVerified(path, output.bytes, type);
      // Checked now, so a refusal happens before anything is uploaded; checked again when opened for the upload.
      await (
        await verify().catch(() => {
          throw invalid();
        })
      ).close();
      if (type === 'application/json') {
        const mail = await readVerified(
          path,
          Math.min(output.bytes, MAIL_MAX_BYTES),
          output.bytes,
        ).catch(() => {
          throw invalid();
        });
        if (!parsedMailSchema.safeParse(safeJson(mail)).success) throw invalid();
      }
      outputs.push({ ...output, open: verify });
    }
    return {
      ok: true,
      job,
      op: parsed.op,
      outputs,
      meta: parsed.meta,
      release: clear,
    };
  }
}

function safeJson(buffer: Buffer): unknown {
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch {
    return undefined;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/**
 * Opens a file the sandbox wrote, so that what is read is exactly `path`: no link (`O_NOFOLLOW`), no FIFO or device that
 * could block or answer anything (`O_NONBLOCK` and a regular-file check), not swapped for another file after the
 * check (the kernel's own name for the open descriptor must be `path`), of exactly `bytes`, starting like `type`.
 */
export async function openVerified(
  path: string,
  bytes: number,
  type: SandboxOutput['type'] | null,
): Promise<FileHandle> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error('not a regular file');
    if (info.size !== bytes) throw new Error('not the size the result states');
    if (process.platform === 'linux' && (await readlink(`/proc/self/fd/${handle.fd}`)) !== path) {
      throw new Error('not the file it claims to be');
    }
    if (type !== null) {
      const head = new Uint8Array(64);
      const { bytesRead } = await handle.read(head, 0, head.length, 0);
      if (!hasSignature(type, head.subarray(0, bytesRead))) throw new Error(`not ${type}`);
    }
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

/** Reads a whole small file through `openVerified`. With `bytes` null, any size up to `max`. */
async function readVerified(path: string, max: number, bytes: number | null): Promise<Buffer> {
  let size = bytes;
  if (size === null) {
    const entry = await lstat(path);
    if (!entry.isFile() || entry.size > max) throw new Error('too large');
    size = entry.size;
  }
  if (size > max) throw new Error('too large');
  const handle = await openVerified(path, size, null);
  try {
    const buffer = Buffer.alloc(size);
    await handle.read(buffer, 0, size, 0);
    return buffer;
  } finally {
    await handle.close();
  }
}
