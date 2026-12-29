// SPDX-License-Identifier: AGPL-3.0-only
// Joins chunk transcripts into one (03-ai §3.3 item 4): align the overlap by the longest common token run after the
// Arabic fold, keep it once, drop the duplicate.
import { normalizeArabic } from '@dawwen/core';
import type { Chunk } from './chunker.js';

/** A transcript segment, times in milliseconds (E2 F2.1 Behavior 4). Chunk results are relative to the chunk. */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
  confidence?: number;
  words?: { start: number; end: number; w: string; confidence?: number }[];
}

/** What the STT stage keeps of one chunk's `SttResult` (03-ai §3.1) for stitching. */
export interface ChunkTranscript {
  text: string;
  segments: TranscriptSegment[];
}

export interface StitchPart {
  chunk: Pick<Chunk, 'ix' | 'startMs' | 'endMs' | 'overlapMs'>;
  transcript: ChunkTranscript;
}

export type JoinMethod =
  /** The overlap was found and its duplicate dropped. */
  | 'overlap'
  /** No common run in the overlap: joined as is (a word on the cut may repeat). */
  | 'concat'
  /** The previous chunk is missing (failed): nothing to align with. */
  | 'gap';

export interface JoinReport {
  /** The chunk joined onto what came before. */
  ix: number;
  method: JoinMethod;
  /** Tokens of the incoming chunk dropped as duplicates (the matched run and anything before it). */
  droppedTokens: number;
}

export interface StitchResult {
  text: string;
  /** Segments on the recording's clock. */
  segments: TranscriptSegment[];
  joins: JoinReport[];
}

export interface StitchOptions {
  /** A run must be at least this many tokens to count as the overlap; one shared word is too often chance. */
  minRunTokens?: number;
  /** Speaking-rate ceiling used to size the search window (tokens per second of overlap). */
  tokensPerSecond?: number;
  /** Slack tokens added on each side of the window: the cut word, fillers, a transcript ending early. */
  slackTokens?: number;
}

interface Token {
  raw: string;
  key: string;
}

/** Fold for matching: the shared Arabic fold, then letters and digits only, so "الجاي،" and "الجاى" match. */
const matchKey = (word: string) => normalizeArabic(word).replace(/[^\p{L}\p{N}]/gu, '');

const tokenize = (text: string): Token[] =>
  text
    .split(/\s+/u)
    .filter((raw) => raw.length > 0)
    .map((raw) => ({ raw, key: matchKey(raw) }));

/**
 * The longest run of equal keys between the end of `a` and the start of `b`. Ties go to the run that ends latest in
 * `a`, i.e. closest to the cut. Tokens without a key (bare punctuation) never match.
 */
function longestRun(
  a: readonly Token[],
  b: readonly Token[],
): { aEnd: number; bEnd: number; length: number } {
  let best = { aEnd: -1, bEnd: -1, length: 0 };
  let prev = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    const row = new Uint16Array(b.length + 1);
    for (let j = 1; j <= b.length; j += 1) {
      const x = a[i - 1] as Token;
      const y = b[j - 1] as Token;
      if (x.key !== '' && x.key === y.key) {
        row[j] = (prev[j - 1] ?? 0) + 1;
        const length = row[j] ?? 0;
        if (length > best.length || (length === best.length && i - 1 > best.aEnd)) {
          best = { aEnd: i - 1, bEnd: j - 1, length };
        }
      }
    }
    prev = row;
  }
  return best;
}

/**
 * Stitches chunk transcripts in chunk order. `parts` may skip chunks (a failed chunk): the next part is then joined
 * without alignment and reported as a `gap`. Text: tokens of the earlier chunk after the matched run and tokens of
 * the later chunk up to the end of the run are dropped, since both are the cut edges of the audio. Segments: moved to
 * the recording's clock; inside an overlap, the earlier chunk keeps what starts before the overlap's middle.
 */
export function stitchTranscripts(
  parts: readonly StitchPart[],
  options: StitchOptions = {},
): StitchResult {
  const minRun = options.minRunTokens ?? 2;
  const rate = options.tokensPerSecond ?? 5;
  const slack = options.slackTokens ?? 8;
  const ordered = [...parts].sort((x, y) => x.chunk.ix - y.chunk.ix);

  let tokens: Token[] = [];
  let segments: TranscriptSegment[] = [];
  const joins: JoinReport[] = [];
  let previous: StitchPart['chunk'] | undefined;

  for (const part of ordered) {
    const { chunk } = part;
    const incoming = tokenize(part.transcript.text);
    const shifted = part.transcript.segments.map((s) => shiftSegment(s, chunk.startMs));

    if (previous === undefined) {
      tokens = incoming;
      segments = shifted;
    } else {
      const adjacent = chunk.ix === previous.ix + 1;
      let method: JoinMethod = adjacent ? 'concat' : 'gap';
      let dropped = 0;
      if (adjacent && chunk.overlapMs > 0) {
        const window = Math.ceil((chunk.overlapMs / 1000) * rate) + slack;
        const tailFrom = Math.max(0, tokens.length - window);
        const run = longestRun(tokens.slice(tailFrom), incoming.slice(0, window));
        if (run.length >= minRun) {
          method = 'overlap';
          tokens = tokens.slice(0, tailFrom + run.aEnd + 1);
          dropped = run.bEnd + 1;
        }
      }
      tokens = tokens.concat(incoming.slice(dropped));
      joins.push({ ix: chunk.ix, method, droppedTokens: dropped });

      // Overlap on the clock: [chunk.startMs, previous.endMs]. Split it at its middle.
      const split =
        adjacent && chunk.overlapMs > 0
          ? Math.round((chunk.startMs + previous.endMs) / 2)
          : chunk.startMs;
      segments = segments
        .filter((s) => s.start < split)
        .concat(shifted.filter((s) => s.start >= split));
    }
    previous = chunk;
  }
  return { text: tokens.map((t) => t.raw).join(' '), segments, joins };
}

function shiftSegment(segment: TranscriptSegment, offsetMs: number): TranscriptSegment {
  const shifted: TranscriptSegment = {
    ...segment,
    start: segment.start + offsetMs,
    end: segment.end + offsetMs,
  };
  if (segment.words) {
    shifted.words = segment.words.map((w) => ({
      ...w,
      start: w.start + offsetMs,
      end: w.end + offsetMs,
    }));
  }
  return shifted;
}
