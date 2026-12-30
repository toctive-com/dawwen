// SPDX-License-Identifier: AGPL-3.0-only
// Server-side voice activity detection for the `normalize` stage (E2 F2.1 Behavior 2, 03-ai §3.3 item 1).
//
// 03-ai §3.3 names Silero VAD (ONNX on CPU) as an example with "verify footprint". Until that is measured, the default
// detector is an adaptive energy gate: no native dependency, linear time, deterministic. Both sit behind
// `VoiceActivityDetector`, so swapping in a model-based detector changes no caller.
import type { CaptureFailureCode } from '@dawwen/core';

/** A span of the recording in milliseconds from its start, `end` exclusive. */
export interface Span {
  start: number;
  end: number;
}

/** Mono PCM as decoded from `normalized.opus` (16 kHz). Float samples are in [-1, 1]; int samples are `s16le`. */
export interface Pcm {
  samples: Float32Array | Int16Array;
  sampleRate: number;
}

export interface VadResult {
  durationMs: number;
  /** Ordered, non-overlapping spans of speech. */
  speech: Span[];
  /** Total length of `speech`. */
  speechMs: number;
}

export interface VoiceActivityDetector {
  readonly id: string;
  detect(pcm: Pcm): VadResult;
}

/** E2 F2.1 Behavior 2: VAD speech under 0.5 s means an empty recording (`E_EMPTY_AUDIO`). */
export const EMPTY_AUDIO_SPEECH_MS = 500;

/** The `captures.failure_code` of an empty recording, which then goes to `needs_review` (E2 F2.1 AC 3). */
export const EMPTY_AUDIO = 'E_EMPTY_AUDIO' satisfies CaptureFailureCode;

export const isEmptyAudio = (vad: VadResult): boolean => vad.speechMs < EMPTY_AUDIO_SPEECH_MS;

export interface EnergyVadOptions {
  /** Analysis frame. */
  frameMs?: number;
  /** A frame is speech when it is this far above the noise floor (or within this of the loud frames). */
  marginDb?: number;
  /** Nothing quieter than this is ever speech, whatever the floor. */
  absoluteFloorDb?: number;
  /** Below this spread between the quietest frames and the loudest one, the whole recording is steady noise. */
  minSpreadDb?: number;
  /** Pauses shorter than this inside speech are bridged (they are breaths between words, not silences). */
  bridgeMs?: number;
  /** Bursts of energy shorter than this are clicks, not speech. */
  minSpeechMs?: number;
  /** Added before and after each speech span so word onsets and tails are not clipped. */
  padMs?: number;
}

const DEFAULTS: Required<EnergyVadOptions> = {
  frameMs: 20,
  marginDb: 12,
  minSpreadDb: 10,
  absoluteFloorDb: -50,
  bridgeMs: 200,
  minSpeechMs: 80,
  padMs: 40,
};

/** The value at fraction `q` of the sorted values. */
function quantile(sorted: Float64Array, q: number): number {
  if (sorted.length === 0) return -Infinity;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? -Infinity;
}

function frameLevels(pcm: Pcm, frame: number): Float64Array {
  const { samples } = pcm;
  const scale = samples instanceof Int16Array ? 1 / 32_768 : 1;
  const count = Math.ceil(samples.length / frame);
  const levels = new Float64Array(count);
  for (let f = 0; f < count; f += 1) {
    const from = f * frame;
    const to = Math.min(samples.length, from + frame);
    let energy = 0;
    for (let i = from; i < to; i += 1) {
      const s = (samples[i] ?? 0) * scale;
      energy += s * s;
    }
    const rms = Math.sqrt(energy / Math.max(1, to - from));
    levels[f] = 20 * Math.log10(rms + 1e-10);
  }
  return levels;
}

/**
 * An adaptive energy gate. The noise floor is the 10th percentile of frame levels and the loud level the loudest frame.
 * A recording whose loudest frame is less than `minSpreadDb` above its floor is steady noise and has no speech.
 * Otherwise a frame is speech above `max(absoluteFloorDb, min(floor + margin, loud − margin))`. So a quiet room and a
 * noisy car both get a threshold between their own pauses and their own words, a few seconds of speech in ten minutes
 * of noise is still found, a recording without pauses counts as speech, and a near-silent file counts as none.
 */
export function createEnergyVad(options: EnergyVadOptions = {}): VoiceActivityDetector {
  const o = { ...DEFAULTS, ...options };
  return {
    id: 'energy-v1',
    detect(pcm) {
      if (!(pcm.sampleRate > 0)) throw new RangeError('sampleRate must be positive');
      const frame = Math.max(1, Math.round((o.frameMs * pcm.sampleRate) / 1000));
      const frameMs = (frame * 1000) / pcm.sampleRate;
      const durationMs = Math.round((pcm.samples.length * 1000) / pcm.sampleRate);
      const levels = frameLevels(pcm, frame);
      const sorted = Float64Array.from(levels).sort();
      const floor = quantile(sorted, 0.1);
      const loud = sorted.at(-1) ?? -Infinity;
      // A steady signal (hiss, hum, engine drone) has no contrast between pauses and words: it is never speech, however
      // loud. Speech always varies from syllable to syllable, so even a recording without pauses passes this.
      if (!(loud - floor >= o.minSpreadDb)) return { durationMs, speech: [], speechMs: 0 };
      const threshold = Math.max(
        o.absoluteFloorDb,
        Math.min(floor + o.marginDb, loud - o.marginDb),
      );

      // Runs of voiced frames, in frame indices.
      const runs: [number, number][] = [];
      for (let f = 0; f < levels.length; f += 1) {
        if ((levels[f] ?? -Infinity) < threshold) continue;
        const last = runs.at(-1);
        if (last && last[1] === f) last[1] = f + 1;
        else runs.push([f, f + 1]);
      }

      const bridge = Math.round(o.bridgeMs / frameMs);
      const bridged: [number, number][] = [];
      for (const run of runs) {
        const last = bridged.at(-1);
        if (last && run[0] - last[1] <= bridge) last[1] = run[1];
        else bridged.push([...run]);
      }

      const speech: Span[] = [];
      for (const [from, to] of bridged) {
        if ((to - from) * frameMs < o.minSpeechMs) continue;
        const start = Math.max(0, Math.round(from * frameMs - o.padMs));
        const end = Math.min(durationMs, Math.round(to * frameMs + o.padMs));
        const last = speech.at(-1);
        if (last && start <= last.end) last.end = Math.max(last.end, end);
        else speech.push({ start, end });
      }
      return { durationMs, speech, speechMs: speech.reduce((sum, s) => sum + s.end - s.start, 0) };
    },
  };
}

/**
 * The silences of a VAD result: the gaps between speech spans, plus the lead-in and the tail, each at least `minMs`
 * long.
 */
export function silences(vad: Pick<VadResult, 'durationMs' | 'speech'>, minMs = 0): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const span of vad.speech) {
    if (span.start - at >= minMs && span.start > at) out.push({ start: at, end: span.start });
    at = Math.max(at, span.end);
  }
  if (vad.durationMs - at >= minMs && vad.durationMs > at)
    out.push({ start: at, end: vad.durationMs });
  return out;
}
