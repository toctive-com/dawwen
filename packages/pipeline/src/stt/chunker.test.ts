// SPDX-License-Identifier: AGPL-3.0-only
import { synthSpeechPcm, type SynthSpan } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import {
  MEETING_CHUNKING,
  VOICE_NOTE_CHUNKING,
  chunkMode,
  contextTail,
  planChunks,
  policyForAdapter,
  type Chunk,
  type ChunkingPolicy,
} from './chunker.js';
import { createEnergyVad, type Span } from './vad.js';

const MIN = 60_000;

/** Speech in `phraseMs` phrases separated by `pauseMs` pauses, for `totalMs`. */
function talk(totalMs: number, phraseMs: number, pauseMs: number) {
  const speech: Span[] = [];
  for (let at = 0; at < totalMs; at += phraseMs + pauseMs) {
    speech.push({ start: at, end: Math.min(totalMs, at + phraseMs) });
  }
  return { durationMs: totalMs, speech };
}

/** The invariants every plan must hold. */
function expectValidPlan(chunks: Chunk[], durationMs: number, policy: ChunkingPolicy) {
  expect(chunks[0]?.startMs).toBe(0);
  expect(chunks[0]?.overlapMs).toBe(0);
  expect(chunks.at(-1)?.endMs).toBe(durationMs);
  expect(chunks.at(-1)?.cut).toBe('end');
  chunks.forEach((chunk, i) => {
    expect(chunk.ix).toBe(i);
    expect(chunk.endMs - chunk.startMs).toBeLessThanOrEqual(policy.maxChunkMs);
    if (i > 0) {
      const prev = chunks[i - 1] as Chunk;
      expect(chunk.overlapMs).toBe(policy.overlapMs);
      expect(chunk.startMs).toBe(prev.endMs - policy.overlapMs);
    }
    if (chunks.length > 1) {
      // No tiny tail: every chunk is at least the minimum (the even split guarantees it).
      expect(chunk.endMs - chunk.startMs).toBeGreaterThanOrEqual(
        Math.min(policy.minChunkMs, durationMs),
      );
    }
  });
}

describe('planChunks', () => {
  test('audio within the 5 min cap is one chunk (E2 F2.1 Behavior 2)', () => {
    const chunks = planChunks(talk(300_000, 4_000, 600), VOICE_NOTE_CHUNKING);
    expect(chunks).toEqual([{ ix: 0, startMs: 0, endMs: 300_000, overlapMs: 0, cut: 'end' }]);
  });

  test('zero-length audio has no chunks', () => {
    expect(planChunks({ durationMs: 0, speech: [] }, VOICE_NOTE_CHUNKING)).toEqual([]);
  });

  test('a 20 min ramble is cut into even chunks at silences ≥ 400 ms with a 1.5 s overlap', () => {
    const vad = talk(20 * MIN, 6_000, 500);
    const chunks = planChunks(vad, VOICE_NOTE_CHUNKING);
    expectValidPlan(chunks, vad.durationMs, VOICE_NOTE_CHUNKING);
    expect(chunks).toHaveLength(5);
    for (const chunk of chunks.slice(0, -1)) {
      expect(chunk.cut).toBe('silence');
      // The cut is the middle of a pause, never inside speech.
      expect(vad.speech.some((s) => chunk.endMs > s.start && chunk.endMs < s.end)).toBe(false);
      expect(chunk.endMs - chunk.startMs).toBeGreaterThanOrEqual(MIN);
    }
  });

  test('pauses shorter than 400 ms are not clean cuts; the longest short pause is used instead', () => {
    const speech: Span[] = [];
    // Phrases of 5 s with 200 ms breaths, and one 300 ms pause near 200 s.
    for (let at = 0; at < 400_000; at += 5_200) speech.push({ start: at, end: at + 5_000 });
    const long = speech.findIndex((s) => s.start >= 200_000);
    (speech[long - 1] as Span).end -= 100;
    const chunks = planChunks({ durationMs: 400_000, speech }, VOICE_NOTE_CHUNKING);
    expect(chunks[0]?.cut).toBe('pause');
    expect(chunks[0]?.endMs).toBe(
      Math.round(((speech[long - 1] as Span).end + (speech[long] as Span).start) / 2),
    );
  });

  test('a pause near the cap is not used when it would leave a tiny last chunk', () => {
    // 310 s whose only clean pause is at 299 s: cutting there would leave a 12.5 s chunk.
    const speech: Span[] = [];
    for (let at = 0; at < 310_000; at += 5_200)
      speech.push({ start: at, end: Math.min(310_000, at + 5_000) });
    const vad = {
      durationMs: 310_000,
      speech: [...speech.filter((s) => s.end <= 298_800), { start: 299_400, end: 310_000 }],
    };
    const chunks = planChunks(vad, VOICE_NOTE_CHUNKING);
    expectValidPlan(chunks, 310_000, VOICE_NOTE_CHUNKING);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.endMs).toBeLessThanOrEqual(310_000 - MIN + 1_500);
    expect(chunks[0]?.cut).toBe('pause');
  });

  test('random recordings never get a chunk under the minimum (500 seeds)', () => {
    let state = 7;
    const next = () =>
      (state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0) / 4_294_967_296;
    for (let seed = 0; seed < 500; seed += 1) {
      const durationMs = 300_001 + Math.floor(next() * 1_500_000);
      const speech: Span[] = [];
      for (let at = 0; at < durationMs;) {
        const end = Math.min(durationMs, at + 1_000 + Math.floor(next() * 40_000));
        speech.push({ start: at, end });
        at = end + Math.floor(next() * 1_500);
      }
      const policy = next() < 0.5 ? VOICE_NOTE_CHUNKING : MEETING_CHUNKING;
      expectValidPlan(planChunks({ durationMs, speech }, policy), durationMs, policy);
    }
  });

  test('continuous speech gets a hard cut at the even split point', () => {
    const chunks = planChunks(
      { durationMs: 400_000, speech: [{ start: 0, end: 400_000 }] },
      VOICE_NOTE_CHUNKING,
    );
    expectValidPlan(chunks, 400_000, VOICE_NOTE_CHUNKING);
    expect(chunks.map((c) => c.cut)).toEqual(['hard', 'end']);
  });

  test('prefers the silence nearest the even split over a later one', () => {
    // 400 s: pauses at ~150 s, ~205 s and ~290 s; the even split is ~200 s.
    const speech: Span[] = [
      { start: 0, end: 150_000 },
      { start: 151_000, end: 205_000 },
      { start: 206_000, end: 290_000 },
      { start: 291_000, end: 400_000 },
    ];
    const chunks = planChunks({ durationMs: 400_000, speech }, VOICE_NOTE_CHUNKING);
    expect(chunks[0]?.endMs).toBe(205_500);
  });

  test('meetings use ≤ 300 s chunks with a 15 s overlap (03-ai §3.3 meeting variant)', () => {
    const vad = talk(45 * MIN, 8_000, 700);
    const chunks = planChunks(vad, MEETING_CHUNKING);
    expectValidPlan(chunks, vad.durationMs, MEETING_CHUNKING);
    expect(chunks.slice(1).every((c) => c.overlapMs === 15_000)).toBe(true);
  });

  test('an adapter cap of 60 s (google/chirp-3) lowers the chunk size', () => {
    const policy = policyForAdapter(VOICE_NOTE_CHUNKING, 60);
    expect(policy.maxChunkMs).toBe(60_000);
    expect(policy.minChunkMs).toBe(30_000);
    const vad = talk(4 * MIN, 3_000, 500);
    const chunks = planChunks(vad, policy);
    expectValidPlan(chunks, vad.durationMs, policy);
    expect(chunks.length).toBeGreaterThanOrEqual(5);
  });

  test('an adapter cap above 300 s keeps the 300 s cap', () => {
    expect(policyForAdapter(VOICE_NOTE_CHUNKING, 1_200).maxChunkMs).toBe(300_000);
  });

  test('rejects a policy whose overlap is not shorter than the shortest chunk', () => {
    expect(() =>
      planChunks(talk(1_000_000, 1_000, 500), { ...VOICE_NOTE_CHUNKING, overlapMs: MIN }),
    ).toThrow(RangeError);
    expect(() => policyForAdapter(MEETING_CHUNKING, 20)).toThrow(RangeError);
  });

  test('plans from a real VAD pass over synthetic audio', () => {
    // 6 min of 20 s phrases with 1 s pauses, through the energy VAD (low sample rate keeps the test fast).
    const script: SynthSpan[] = [];
    for (let at = 0; at < 6 * MIN; at += 21_000) {
      script.push({ kind: 'speech', ms: 20_000 }, { kind: 'silence', ms: 1_000 });
    }
    const samples = synthSpeechPcm(script, { seed: 'plan', sampleRate: 4_000 });
    const vad = createEnergyVad().detect({ samples, sampleRate: 4_000 });
    const chunks = planChunks(vad, VOICE_NOTE_CHUNKING);
    expectValidPlan(chunks, vad.durationMs, VOICE_NOTE_CHUNKING);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.cut).toBe('silence');
    // The cut sits in one of the scripted 1 s pauses.
    const offset = (chunks[0]?.endMs ?? 0) % 21_000;
    expect(offset).toBeGreaterThan(20_000);
  });
});

describe('chunkMode', () => {
  test('sequential up to 10 min, parallel ×4 above, meetings always sequential', () => {
    expect(chunkMode(10 * MIN, VOICE_NOTE_CHUNKING)).toEqual({ kind: 'sequential' });
    expect(chunkMode(10 * MIN + 1, VOICE_NOTE_CHUNKING)).toEqual({
      kind: 'parallel',
      concurrency: 4,
    });
    expect(chunkMode(90 * MIN, MEETING_CHUNKING)).toEqual({ kind: 'sequential' });
  });
});

describe('contextTail', () => {
  test('keeps short text whole', () => {
    expect(contextTail('  عندي meeting بكرة  ')).toBe('عندي meeting بكرة');
  });

  test('takes about the last 200 characters, starting on a word', () => {
    const words = Array.from({ length: 80 }, (_, i) => `كلمة${i}`).join(' ');
    const tail = contextTail(words);
    expect(tail.length).toBeLessThanOrEqual(200);
    expect(tail.length).toBeGreaterThan(180);
    expect(words.endsWith(tail)).toBe(true);
    expect(words.includes(` ${tail}`)).toBe(true);
  });
});
