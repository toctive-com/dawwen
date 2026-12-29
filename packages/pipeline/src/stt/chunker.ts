// SPDX-License-Identifier: AGPL-3.0-only
// Long-audio chunking (03-ai §3.3 items 2–3; E2 F2.1 Behavior 2, F8.4 for meetings). This file owns the numbers; the
// normalize stage (T2.1-02) and the meeting lane only pick a policy.
import { silences, type Span, type VadResult } from './vad.js';

export interface ChunkingPolicy {
  /** Shortest chunk the planner aims for (03-ai §3.3: 60 s). */
  minChunkMs: number;
  /** Longest chunk, overlap included: the §3.3 300 s cap, lowered to the adapter's `maxSecondsPerRequest`. */
  maxChunkMs: number;
  /** Audio repeated at the start of each chunk after the first, so a word on the cut is heard whole once. */
  overlapMs: number;
  /** A pause at least this long is a clean place to cut (03-ai §3.3: 400 ms). */
  minSilenceMs: number;
  /** Meetings always run sequentially so context and the speaker roster carry over (03-ai §3.3, §3.5). */
  meeting: boolean;
}

/** Single-voice notes: 60–300 s chunks, 1.5 s overlap (03-ai §3.3 items 2–3). */
export const VOICE_NOTE_CHUNKING: Readonly<ChunkingPolicy> = Object.freeze({
  minChunkMs: 60_000,
  maxChunkMs: 300_000,
  overlapMs: 1_500,
  minSilenceMs: 400,
  meeting: false,
});

/** Meetings (`stt.diarize`, F8.4): chunks ≤ 300 s with a 15 s overlap, always sequential (03-ai §3.3 item 2). */
export const MEETING_CHUNKING: Readonly<ChunkingPolicy> = Object.freeze({
  ...VOICE_NOTE_CHUNKING,
  overlapMs: 15_000,
  meeting: true,
});

/** Audio longer than this is transcribed in parallel (voice notes only, 03-ai §3.3 item 3). */
export const PARALLEL_ABOVE_MS = 10 * 60_000;
/** Parallel mode concurrency (03-ai §3.3 item 3). */
export const PARALLEL_CONCURRENCY = 4;
/** `contextText` is the last ~200 characters of the previous chunk's transcript (03-ai §3.3 item 3). */
export const CONTEXT_CHARS = 200;

/**
 * The policy for one adapter: the chunk cap drops to `maxSecondsPerRequest` (e.g. `google/chirp-3` takes ≤ 60 s,
 * T2.1-92) and the minimum follows, so the planner can always split evenly.
 */
export function policyForAdapter(
  policy: ChunkingPolicy,
  maxSecondsPerRequest: number,
): ChunkingPolicy {
  const maxChunkMs = Math.min(policy.maxChunkMs, Math.floor(maxSecondsPerRequest * 1000));
  const minChunkMs = Math.min(policy.minChunkMs, Math.floor(maxChunkMs / 2));
  const result = { ...policy, maxChunkMs, minChunkMs };
  assertPolicy(result);
  return result;
}

function assertPolicy(p: ChunkingPolicy): void {
  if (!(p.maxChunkMs > 0 && p.minChunkMs > 0 && p.minChunkMs <= p.maxChunkMs)) {
    throw new RangeError('chunk bounds must satisfy 0 < min ≤ max');
  }
  if (!(p.overlapMs >= 0 && p.overlapMs < p.minChunkMs)) {
    throw new RangeError('the overlap must be shorter than the shortest chunk');
  }
}

/** How a chunk's end was chosen. */
export type CutKind =
  /** At the middle of a pause ≥ `minSilenceMs`. */
  | 'silence'
  /** No such pause in reach: at the middle of the longest shorter pause. */
  | 'pause'
  /** Continuous speech: at the target point. The overlap still keeps the cut word whole in one chunk. */
  | 'hard'
  /** The end of the recording. */
  | 'end';

export interface Chunk {
  ix: number;
  /** Audio sent for this chunk, overlap included. */
  startMs: number;
  endMs: number;
  /** Audio at the start shared with the previous chunk (`0` for the first). */
  overlapMs: number;
  cut: CutKind;
}

const midpoint = (s: Span) => Math.round((s.start + s.end) / 2);

/**
 * Plans the chunks of a recording. Audio within the cap is one chunk. Longer audio is cut into near-equal chunks
 * (so no tiny tail chunk), each cut at the pause ≥ `minSilenceMs` nearest the even split point and inside
 * `[min, max]` of the chunk's own start; each chunk after the first starts `overlapMs` before the previous cut.
 */
export function planChunks(
  vad: Pick<VadResult, 'durationMs' | 'speech'>,
  policy: ChunkingPolicy,
): Chunk[] {
  assertPolicy(policy);
  const { durationMs } = vad;
  if (!(durationMs > 0)) return [];
  const gaps = silences(vad).filter((g) => g.end > g.start);
  const chunks: Chunk[] = [];
  let start = 0;
  let boundary = 0;
  while (durationMs - start > policy.maxChunkMs) {
    const lo = start + policy.minChunkMs;
    // The next chunk starts `overlapMs` before the cut and must still be at least `minChunkMs` long, so no cut may
    // leave a tiny last chunk (unless min and max are too close for that to be possible at all).
    const tailLimit = durationMs - policy.minChunkMs + policy.overlapMs;
    const hi = Math.max(lo, Math.min(start + policy.maxChunkMs, tailLimit));
    // Split what is left evenly; every chunk after this one also carries an overlap.
    const pieces = Math.ceil(
      (durationMs - start - policy.overlapMs) / (policy.maxChunkMs - policy.overlapMs),
    );
    const target = Math.min(hi, Math.max(lo, start + Math.round((durationMs - start) / pieces)));
    const inReach = gaps.filter((g) => midpoint(g) > lo && midpoint(g) <= hi);
    const clean = inReach.filter((g) => g.end - g.start >= policy.minSilenceMs);
    let cut: number;
    let kind: CutKind;
    if (clean.length > 0) {
      cut = nearest(clean, target);
      kind = 'silence';
    } else if (inReach.length > 0) {
      const longest = Math.max(...inReach.map((g) => g.end - g.start));
      cut = nearest(
        inReach.filter((g) => g.end - g.start === longest),
        target,
      );
      kind = 'pause';
    } else {
      cut = target;
      kind = 'hard';
    }
    chunks.push({
      ix: chunks.length,
      startMs: start,
      endMs: cut,
      overlapMs: boundary - start,
      cut: kind,
    });
    boundary = cut;
    start = cut - policy.overlapMs;
  }
  chunks.push({
    ix: chunks.length,
    startMs: start,
    endMs: durationMs,
    overlapMs: boundary - start,
    cut: 'end',
  });
  return chunks;
}

function nearest(spans: readonly Span[], target: number): number {
  let best = midpoint(spans[0] as Span);
  for (const span of spans) {
    const m = midpoint(span);
    if (Math.abs(m - target) < Math.abs(best - target)) best = m;
  }
  return best;
}

export type ChunkMode = { kind: 'sequential' } | { kind: 'parallel'; concurrency: number };

/**
 * Sequential (each request gets the previous chunk's tail as `contextText`) unless the audio is over 10 min, then
 * parallel with concurrency 4; meetings are always sequential (03-ai §3.3 item 3).
 */
export function chunkMode(durationMs: number, policy: Pick<ChunkingPolicy, 'meeting'>): ChunkMode {
  if (policy.meeting || durationMs <= PARALLEL_ABOVE_MS) return { kind: 'sequential' };
  return { kind: 'parallel', concurrency: PARALLEL_CONCURRENCY };
}

/** The last ~`chars` characters of a transcript, starting on a word. */
export function contextTail(text: string, chars = CONTEXT_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= chars) return trimmed;
  const tail = trimmed.slice(-chars);
  const space = tail.search(/\s/u);
  return space === -1 ? tail : tail.slice(space).trimStart();
}
