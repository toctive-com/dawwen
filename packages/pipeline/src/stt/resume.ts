// SPDX-License-Identifier: AGPL-3.0-only
// Per-chunk transcription with resume (03-ai §3.3 item 5, E2 F2.1 edge case "Chunk 3 of 5 fails permanently").
//
// The capture keeps one `ChunkManifest`: the plan and each chunk's status and transcript. It is saved after every
// chunk that finishes, so a crashed or redeployed worker resumes at the first unfinished chunk and never pays for a
// finished one again. A chunk that fails for good is marked `failed`; the others still run, and the result is
// `partial` (the stage then files `needs_review` with the partial transcript). A later Retry runs the failed chunks
// only. Where the manifest lives (a `captures` column or an object next to `chunks/{n}.opus`) is the store's concern.
import { z } from 'zod';
import { contextTail, type Chunk, type ChunkMode } from './chunker.js';
import { stitchTranscripts, type ChunkTranscript, type StitchResult } from './stitcher.js';

export const CHUNK_STATUSES = ['pending', 'done', 'failed'] as const;
export type ChunkStatus = (typeof CHUNK_STATUSES)[number];

/** Used when a chunk failure carries no `E_…` code of its own. */
export const CHUNK_FAILED = 'E_CHUNK_FAILED';

const segmentSchema = z.object({
  start: z.number().finite(),
  end: z.number().finite(),
  text: z.string(),
  speaker: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  words: z
    .array(
      z.object({
        start: z.number().finite(),
        end: z.number().finite(),
        w: z.string(),
        confidence: z.number().min(0).max(1).optional(),
      }),
    )
    .optional(),
});

const chunkStateSchema = z
  .object({
    ix: z.int().min(0),
    startMs: z.int().min(0),
    endMs: z.int().positive(),
    overlapMs: z.int().min(0),
    status: z.enum(CHUNK_STATUSES),
    attempts: z.int().min(0),
    /** Set when `done`. */
    transcript: z.object({ text: z.string(), segments: z.array(segmentSchema) }).optional(),
    provider: z.string().optional(),
    model: z.string().optional(),
    /** Set when `failed`: an `E_…` code only, never a provider message (it could quote the audio). */
    failureCode: z
      .string()
      .regex(/^E_[A-Z0-9_]+$/)
      .optional(),
  })
  // The status and its data go together: a `done` chunk without a transcript would be skipped forever with nothing to
  // stitch, so such a record is not trusted and the run starts fresh.
  .refine(
    (c) =>
      c.status === 'done'
        ? c.transcript !== undefined && c.failureCode === undefined
        : c.transcript === undefined && (c.status === 'failed') === (c.failureCode !== undefined),
    { message: 'chunk status and data disagree' },
  );

export const chunkManifestSchema = z.object({
  v: z.literal(1),
  captureId: z.string().min(1),
  /** `captures.audio_sha256` of the normalized audio the plan was made for: another audio means another plan. */
  audioSha256: z.string().min(1),
  chunks: z.array(chunkStateSchema).min(1),
});

export type ChunkState = z.infer<typeof chunkStateSchema>;
export type ChunkManifest = z.infer<typeof chunkManifestSchema>;

/** Durable home of the manifest. `load` returns what `save` last stored, or `null`. */
export interface ChunkStateStore {
  load(captureId: string): Promise<unknown>;
  save(manifest: ChunkManifest): Promise<void>;
}

/** A store in memory, for tests and for the single-process dev worker. */
export class InMemoryChunkStateStore implements ChunkStateStore {
  readonly #rows = new Map<string, ChunkManifest>();
  saves = 0;

  load(captureId: string): Promise<unknown> {
    const row = this.#rows.get(captureId);
    return Promise.resolve(row === undefined ? null : structuredClone(row));
  }

  save(manifest: ChunkManifest): Promise<void> {
    this.saves += 1;
    this.#rows.set(manifest.captureId, structuredClone(manifest));
    return Promise.resolve();
  }
}

export interface ChunkTranscribeResult extends ChunkTranscript {
  provider?: string;
  model?: string;
}

/**
 * Transcribes one chunk through the provider chain (T2.1-06 walks the chain and its 03-ai §2.1 retries). Throwing
 * means the chain is exhausted for this chunk; throwing after `signal` aborted means the worker is stopping.
 */
export type TranscribeChunk = (
  chunk: Chunk,
  context: { contextText: string | undefined; signal: AbortSignal },
) => Promise<ChunkTranscribeResult>;

export interface TranscribeInChunksInput {
  captureId: string;
  audioSha256: string;
  plan: readonly Chunk[];
  mode: ChunkMode;
  store: ChunkStateStore;
  transcribe: TranscribeChunk;
  signal?: AbortSignal;
}

export type ChunkedOutcome =
  /** Every chunk is done. */
  | 'complete'
  /** Some chunks failed: a partial transcript and a Retry for those chunks (E2 F2.1 edge cases). */
  | 'partial'
  /** No chunk produced a transcript. */
  | 'failed';

export interface ChunkedTranscription {
  outcome: ChunkedOutcome;
  failedChunks: number[];
  /** Chunks transcribed by this run (not resumed from the manifest). */
  ranChunks: number[];
  manifest: ChunkManifest;
  /** Stitched from the done chunks; a failed chunk shows as a `gap` join. */
  transcript: StitchResult;
}

const sameSpan = (state: ChunkState, chunk: Chunk) =>
  state.ix === chunk.ix &&
  state.startMs === chunk.startMs &&
  state.endMs === chunk.endMs &&
  state.overlapMs === chunk.overlapMs;

/** The stored manifest when it belongs to this audio and plan; otherwise a fresh one (all `pending`). */
export function resumeManifest(
  stored: unknown,
  input: Pick<TranscribeInChunksInput, 'captureId' | 'audioSha256' | 'plan'>,
): ChunkManifest {
  const parsed = chunkManifestSchema.safeParse(stored);
  if (
    parsed.success &&
    parsed.data.captureId === input.captureId &&
    parsed.data.audioSha256 === input.audioSha256 &&
    parsed.data.chunks.length === input.plan.length &&
    parsed.data.chunks.every((state, i) => sameSpan(state, input.plan[i] as Chunk))
  ) {
    return parsed.data;
  }
  return {
    v: 1,
    captureId: input.captureId,
    audioSha256: input.audioSha256,
    chunks: input.plan.map((c) => ({
      ix: c.ix,
      startMs: c.startMs,
      endMs: c.endMs,
      overlapMs: c.overlapMs,
      status: 'pending',
      attempts: 0,
    })),
  };
}

function failureCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^E_[A-Z0-9_]+$/.test(code) ? code : CHUNK_FAILED;
}

/**
 * Transcribes the chunks that are not `done`, saving the manifest after each one, then stitches what is done.
 * Rejects (leaving the manifest at the last finished chunk) when `signal` aborts or the store fails.
 */
export async function transcribeInChunks(
  input: TranscribeInChunksInput,
): Promise<ChunkedTranscription> {
  if (input.plan.length === 0) throw new RangeError('the chunk plan is empty');
  const signal = input.signal ?? new AbortController().signal;
  const manifest = resumeManifest(await input.store.load(input.captureId), input);
  const ran: number[] = [];

  // Saves run one at a time, each with the manifest as it was when queued.
  let saving: Promise<void> = Promise.resolve();
  const save = () => {
    const snapshot = structuredClone(manifest);
    saving = saving.then(() => input.store.save(snapshot));
    return saving;
  };

  const run = async (ix: number) => {
    signal.throwIfAborted();
    const state = manifest.chunks[ix] as ChunkState;
    const chunk = input.plan[ix] as Chunk;
    const before = ix > 0 ? manifest.chunks[ix - 1] : undefined;
    const contextText =
      input.mode.kind === 'sequential' && before?.status === 'done' && before.transcript
        ? contextTail(before.transcript.text)
        : undefined;
    state.attempts += 1;
    try {
      const result = await input.transcribe(chunk, { contextText, signal });
      signal.throwIfAborted();
      state.status = 'done';
      state.transcript = { text: result.text, segments: result.segments };
      if (result.provider !== undefined) state.provider = result.provider;
      if (result.model !== undefined) state.model = result.model;
      delete state.failureCode;
    } catch (error) {
      if (signal.aborted) throw error;
      state.status = 'failed';
      state.failureCode = failureCode(error);
      delete state.transcript;
    }
    ran.push(ix);
    await save();
  };

  const todo = manifest.chunks.filter((c) => c.status !== 'done').map((c) => c.ix);
  if (input.mode.kind === 'sequential') {
    for (const ix of todo) await run(ix);
  } else {
    const queue = [...todo];
    const workers = Array.from(
      { length: Math.min(input.mode.concurrency, queue.length) },
      async () => {
        for (let ix = queue.shift(); ix !== undefined; ix = queue.shift()) await run(ix);
      },
    );
    await Promise.all(workers);
  }
  await saving;

  const done = manifest.chunks.filter((c) => c.status === 'done');
  const failedChunks = manifest.chunks.filter((c) => c.status === 'failed').map((c) => c.ix);
  const transcript = stitchTranscripts(
    done.flatMap((c) =>
      // zod types optional fields as `T | undefined`; the schema guarantees the shape.
      c.transcript ? [{ chunk: c, transcript: c.transcript as ChunkTranscript }] : [],
    ),
    { chunkCount: manifest.chunks.length },
  );
  const outcome: ChunkedOutcome =
    failedChunks.length === 0 ? 'complete' : done.length === 0 ? 'failed' : 'partial';
  return { outcome, failedChunks, ranChunks: ran.sort((a, b) => a - b), manifest, transcript };
}
