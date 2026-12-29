// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic speech-like PCM for VAD and chunking tests. No real voice is ever committed (06-quality §2): "speech" here
// is a few voiced harmonics with a syllable-rate envelope, "silence" is a quiet noise floor.
import { createHash } from 'node:crypto';

export const SYNTH_SAMPLE_RATE = 16_000;

/** One stretch of the synthetic recording. */
export interface SynthSpan {
  kind: 'speech' | 'silence';
  ms: number;
}

export interface SynthOptions {
  /** Seeds the noise and the pitch, so the same name always gives the same samples. */
  seed?: string;
  sampleRate?: number;
  /** Level of the speech peaks, in dBFS. */
  speechDb?: number;
  /** Level of the background noise everywhere, in dBFS. */
  noiseDb?: number;
}

/** A small deterministic PRNG (mulberry32), seeded from the name. */
function random(seed: string): () => number {
  let state = createHash('sha256').update(seed).digest().readUInt32LE(0);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const fromDb = (db: number) => 10 ** (db / 20);

/**
 * Mono float PCM in [-1, 1] that follows `spans`: voiced harmonics (pitch 110–230 Hz, a 4 Hz syllable envelope that
 * dips to 5 % between syllables, as real speech does) for `speech`, the noise floor alone for `silence`.
 */
export function synthSpeechPcm(
  spans: readonly SynthSpan[],
  options: SynthOptions = {},
): Float32Array {
  const sampleRate = options.sampleRate ?? SYNTH_SAMPLE_RATE;
  const next = random(options.seed ?? 'synthetic-speech');
  const speech = fromDb(options.speechDb ?? -18);
  const noise = fromDb(options.noiseDb ?? -60);
  const total = spans.reduce((sum, span) => sum + Math.round((span.ms * sampleRate) / 1000), 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const span of spans) {
    const length = Math.round((span.ms * sampleRate) / 1000);
    const f0 = 110 + next() * 120;
    const phase = next() * Math.PI * 2;
    for (let i = 0; i < length; i += 1) {
      let sample = (next() * 2 - 1) * noise;
      if (span.kind === 'speech') {
        const t = i / sampleRate;
        const envelope = 0.05 + 0.95 * Math.abs(Math.sin(Math.PI * 4 * t + phase));
        const voiced =
          Math.sin(2 * Math.PI * f0 * t) +
          0.5 * Math.sin(2 * Math.PI * 2 * f0 * t) +
          0.25 * Math.sin(2 * Math.PI * 3 * f0 * t);
        sample += (speech * envelope * voiced) / 1.75;
      }
      out[at + i] = Math.max(-1, Math.min(1, sample));
    }
    at += length;
  }
  return out;
}

/** Converts float PCM to 16-bit integers, as ffmpeg's `s16le` gives them. */
export function toInt16Pcm(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = Math.round(Math.max(-1, Math.min(1, samples[i] ?? 0)) * 32_767);
  }
  return out;
}
