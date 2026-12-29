// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test, vi } from 'vitest';
import { VOICE_NOTE_CHUNKING, planChunks, type Chunk, type ChunkMode } from './chunker.js';
import {
  CHUNK_FAILED,
  InMemoryChunkStateStore,
  resumeManifest,
  transcribeInChunks,
  type ChunkManifest,
  type TranscribeChunk,
} from './resume.js';

/** 20 min of continuous speech: five chunks of ≈ 240 s. */
const PLAN = planChunks(
  { durationMs: 1_200_000, speech: [{ start: 0, end: 1_200_000 }] },
  VOICE_NOTE_CHUNKING,
);
const SEQUENTIAL: ChunkMode = { kind: 'sequential' };
const SHA = 'a'.repeat(64);
const CAPTURE = '01JF0000000000000000000000';

/** Each chunk "hears" its own words and repeats the previous chunk's last two (the overlap). */
const wordsOf = (ix: number) => [`كلمة${ix}أ`, `كلمة${ix}ب`, `كلمة${ix}ج`];
const textOf = (ix: number) =>
  [...(ix > 0 ? wordsOf(ix - 1).slice(1) : []), ...wordsOf(ix)].join(' ');
const FULL = PLAN.map((c) => wordsOf(c.ix).join(' ')).join(' ');

function fakeStt(
  behaviour: (chunk: Chunk) => 'ok' | 'fail' | 'crash' = () => 'ok',
  crash?: AbortController,
) {
  const calls: { ix: number; contextText: string | undefined }[] = [];
  const transcribe: TranscribeChunk = async (chunk, { contextText, signal }) => {
    calls.push({ ix: chunk.ix, contextText });
    await Promise.resolve();
    const what = behaviour(chunk);
    if (what === 'crash') {
      // The worker is being stopped while this chunk is in flight.
      crash?.abort();
      signal.throwIfAborted();
    }
    if (what === 'fail')
      throw Object.assign(new Error('provider said: <audio quote>'), {
        code: 'E_STT_CHAIN_EXHAUSTED',
      });
    return {
      text: textOf(chunk.ix),
      segments: [{ start: 2_000, end: 3_000, text: wordsOf(chunk.ix)[0] as string }],
      provider: 'openrouter-stt',
      model: 'fake/model',
    };
  };
  return { transcribe, calls };
}

const base = (
  store: InMemoryChunkStateStore,
  transcribe: TranscribeChunk,
  mode: ChunkMode = SEQUENTIAL,
) => ({
  captureId: CAPTURE,
  audioSha256: SHA,
  plan: PLAN,
  mode,
  store,
  transcribe,
});

describe('transcribeInChunks', () => {
  test('transcribes every chunk in order, passes the previous tail as contextText, and stitches', async () => {
    expect(PLAN).toHaveLength(5);
    const store = new InMemoryChunkStateStore();
    const stt = fakeStt();
    const result = await transcribeInChunks(base(store, stt.transcribe));
    expect(result.outcome).toBe('complete');
    expect(result.transcript.text).toBe(FULL);
    expect(result.transcript.joins.every((j) => j.method === 'overlap')).toBe(true);
    expect(stt.calls.map((c) => c.ix)).toEqual([0, 1, 2, 3, 4]);
    expect(stt.calls[0]?.contextText).toBeUndefined();
    expect(stt.calls[2]?.contextText).toBe(textOf(1));
    // Saved after every chunk, so a crash loses at most the chunk in flight.
    expect(store.saves).toBe(5);
    const stored = (await store.load(CAPTURE)) as ChunkManifest;
    expect(stored.chunks.every((c) => c.status === 'done' && c.attempts === 1)).toBe(true);
    expect(stored.chunks[0]?.provider).toBe('openrouter-stt');
    // Segments move to the recording clock.
    expect(result.transcript.segments[1]?.start).toBe((PLAN[1]?.startMs ?? 0) + 2_000);
  });

  test('a crash mid-run resumes from the last finished chunk; finished chunks are never transcribed again', async () => {
    const store = new InMemoryChunkStateStore();
    const crash = new AbortController();
    const first = fakeStt((c) => (c.ix === 2 ? 'crash' : 'ok'), crash);
    await expect(
      transcribeInChunks({ ...base(store, first.transcribe), signal: crash.signal }),
    ).rejects.toThrow();
    expect(first.calls.map((c) => c.ix)).toEqual([0, 1, 2]);
    const saved = (await store.load(CAPTURE)) as ChunkManifest;
    expect(saved.chunks.map((c) => c.status)).toEqual([
      'done',
      'done',
      'pending',
      'pending',
      'pending',
    ]);

    // A new worker picks the job up.
    const second = fakeStt();
    const result = await transcribeInChunks(base(store, second.transcribe));
    expect(second.calls.map((c) => c.ix)).toEqual([2, 3, 4]);
    // The resumed chunk still gets the finished chunk's tail as context.
    expect(second.calls[0]?.contextText).toBe(textOf(1));
    expect(result.ranChunks).toEqual([2, 3, 4]);
    expect(result.outcome).toBe('complete');
    expect(result.transcript.text).toBe(FULL);
    // The interrupted attempt never finished, so it is not counted.
    expect(result.manifest.chunks[2]?.attempts).toBe(1);
  });

  test('an abort before any chunk changes nothing', async () => {
    const store = new InMemoryChunkStateStore();
    const stop = new AbortController();
    stop.abort();
    const stt = fakeStt();
    await expect(
      transcribeInChunks({ ...base(store, stt.transcribe), signal: stop.signal }),
    ).rejects.toThrow();
    expect(stt.calls).toEqual([]);
    expect(store.saves).toBe(0);
  });

  test('chunk 3 of 5 fails for good: the others run, the result is partial with a gap, the code is kept', async () => {
    const store = new InMemoryChunkStateStore();
    const stt = fakeStt((c) => (c.ix === 2 ? 'fail' : 'ok'));
    const result = await transcribeInChunks(base(store, stt.transcribe));
    expect(result.outcome).toBe('partial');
    expect(result.failedChunks).toEqual([2]);
    expect(stt.calls.map((c) => c.ix)).toEqual([0, 1, 2, 3, 4]);
    // No context across a failed chunk.
    expect(stt.calls[3]?.contextText).toBeUndefined();
    expect(result.transcript.joins.find((j) => j.ix === 3)?.method).toBe('gap');
    // Only what chunk 4 heard of chunk 3's audio (its overlap) survives.
    expect(result.transcript.text).not.toContain('كلمة2أ');
    const failed = result.manifest.chunks[2];
    expect(failed).toMatchObject({
      status: 'failed',
      failureCode: 'E_STT_CHAIN_EXHAUSTED',
      attempts: 1,
    });
    // The provider's message is never stored.
    expect(JSON.stringify(await store.load(CAPTURE))).not.toContain('audio quote');

    // Retry runs that chunk only and completes the transcript.
    const retry = fakeStt();
    const again = await transcribeInChunks(base(store, retry.transcribe));
    expect(retry.calls.map((c) => c.ix)).toEqual([2]);
    expect(again.outcome).toBe('complete');
    expect(again.transcript.text).toBe(FULL);
    expect(again.manifest.chunks[2]).not.toHaveProperty('failureCode');
  });

  test('a failed first or last chunk is reported as missing, with a leading gap join', async () => {
    const stt = fakeStt((c) => (c.ix === 0 || c.ix === 4 ? 'fail' : 'ok'));
    const result = await transcribeInChunks(base(new InMemoryChunkStateStore(), stt.transcribe));
    expect(result.outcome).toBe('partial');
    expect(result.transcript.missingChunks).toEqual([0, 4]);
    expect(result.transcript.joins[0]).toEqual({ ix: 1, method: 'gap', droppedTokens: 0 });
    expect(result.transcript.text).not.toContain('كلمة4ج');
  });

  test('an error without an E_ code is stored as E_CHUNK_FAILED', async () => {
    const store = new InMemoryChunkStateStore();
    const transcribe: TranscribeChunk = (chunk) =>
      chunk.ix === 0
        ? Promise.reject(new Error('boom'))
        : Promise.resolve({ text: 'x', segments: [] });
    const result = await transcribeInChunks(base(store, transcribe));
    expect(result.manifest.chunks[0]?.failureCode).toBe(CHUNK_FAILED);
  });

  test('every chunk failing is a failed outcome', async () => {
    const result = await transcribeInChunks(
      base(new InMemoryChunkStateStore(), fakeStt(() => 'fail').transcribe),
    );
    expect(result.outcome).toBe('failed');
    expect(result.transcript.text).toBe('');
  });

  test('parallel mode runs at most 4 chunks at once, without contextText, and stitches in order', async () => {
    let running = 0;
    let peak = 0;
    const calls: (string | undefined)[] = [];
    const transcribe: TranscribeChunk = async (chunk, { contextText }) => {
      calls.push(contextText);
      running += 1;
      peak = Math.max(peak, running);
      // Later chunks finish first.
      await new Promise((r) => setTimeout(r, (PLAN.length - chunk.ix) * 2));
      running -= 1;
      return { text: textOf(chunk.ix), segments: [] };
    };
    const store = new InMemoryChunkStateStore();
    const result = await transcribeInChunks(
      base(store, transcribe, { kind: 'parallel', concurrency: 4 }),
    );
    expect(peak).toBe(4);
    expect(calls.every((c) => c === undefined)).toBe(true);
    expect(result.transcript.text).toBe(FULL);
    expect(store.saves).toBe(5);
    const stored = (await store.load(CAPTURE)) as ChunkManifest;
    expect(stored.chunks.every((c) => c.status === 'done')).toBe(true);
  });

  test('a store failure stops the run', async () => {
    const store = new InMemoryChunkStateStore();
    vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('db down'));
    await expect(transcribeInChunks(base(store, fakeStt().transcribe))).rejects.toThrow('db down');
  });

  test('rejects an empty plan', async () => {
    await expect(
      transcribeInChunks({
        ...base(new InMemoryChunkStateStore(), fakeStt().transcribe),
        plan: [],
      }),
    ).rejects.toThrow(RangeError);
  });
});

describe('resumeManifest', () => {
  const input = { captureId: CAPTURE, audioSha256: SHA, plan: PLAN };
  const done = (): ChunkManifest => {
    const m = resumeManifest(null, input);
    m.chunks[0] = {
      ...(m.chunks[0] as ChunkManifest['chunks'][number]),
      status: 'done',
      attempts: 1,
      transcript: { text: 'x', segments: [] },
    };
    return m;
  };

  test('keeps a stored manifest for the same audio and plan', () => {
    expect(resumeManifest(done(), input).chunks[0]?.status).toBe('done');
  });

  test('starts over when the audio changed (re-normalized)', () => {
    expect(
      resumeManifest(done(), { ...input, audioSha256: 'b'.repeat(64) }).chunks[0]?.status,
    ).toBe('pending');
  });

  test('starts over when the plan changed (another adapter cap)', () => {
    const plan = PLAN.map((c, i) => (i === 1 ? { ...c, endMs: c.endMs - 1_000 } : c));
    expect(resumeManifest(done(), { ...input, plan }).chunks[0]?.status).toBe('pending');
  });

  test('starts over when a chunk is done without a transcript (corrupt record) instead of crashing', async () => {
    const corrupt = done();
    delete (corrupt.chunks[0] as { transcript?: unknown }).transcript;
    expect(resumeManifest(corrupt, input).chunks[0]?.status).toBe('pending');

    const store = new InMemoryChunkStateStore();
    await store.save(corrupt);
    const stt = fakeStt();
    const result = await transcribeInChunks(base(store, stt.transcribe));
    expect(stt.calls.map((c) => c.ix)).toEqual([0, 1, 2, 3, 4]);
    expect(result.outcome).toBe('complete');
  });

  test('starts over when status and failure code disagree', () => {
    const failedNoCode = resumeManifest(null, input);
    (failedNoCode.chunks[1] as { status: string }).status = 'failed';
    expect(resumeManifest(failedNoCode, input).chunks[1]?.status).toBe('pending');
    const pendingWithCode = done();
    (pendingWithCode.chunks[1] as { failureCode?: string }).failureCode = 'E_X';
    expect(resumeManifest(pendingWithCode, input).chunks[0]?.status).toBe('pending');
  });

  test('starts over on a malformed or foreign manifest', () => {
    expect(resumeManifest({ v: 2 }, input).chunks.every((c) => c.status === 'pending')).toBe(true);
    expect(resumeManifest({ ...done(), captureId: 'other' }, input).chunks[0]?.status).toBe(
      'pending',
    );
    const leaky = done();
    (leaky.chunks[1] as { failureCode?: string }).failureCode = 'provider said: <audio quote>';
    expect(resumeManifest(leaky, input).chunks[0]?.status).toBe('pending');
  });
});
