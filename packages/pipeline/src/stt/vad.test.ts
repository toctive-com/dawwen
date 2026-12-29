// SPDX-License-Identifier: AGPL-3.0-only
import { SYNTH_SAMPLE_RATE, synthSpeechPcm, toInt16Pcm, type SynthSpan } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import { createEnergyVad, isEmptyAudio, silences, type Span } from './vad.js';

const vad = createEnergyVad();
const pcm = (spans: SynthSpan[], seed = 'vad') => ({
  samples: synthSpeechPcm(spans, { seed }),
  sampleRate: SYNTH_SAMPLE_RATE,
});

/** The speech spans the script describes, on the recording's clock. */
function expected(spans: SynthSpan[]): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.kind === 'speech') out.push({ start: at, end: at + s.ms });
    at += s.ms;
  }
  return out;
}

describe('energy VAD', () => {
  test('finds each speech span within 100 ms of the truth', () => {
    const script: SynthSpan[] = [
      { kind: 'silence', ms: 700 },
      { kind: 'speech', ms: 2_000 },
      { kind: 'silence', ms: 900 },
      { kind: 'speech', ms: 1_500 },
      { kind: 'silence', ms: 500 },
    ];
    const result = vad.detect(pcm(script));
    expect(result.durationMs).toBe(5_600);
    const truth = expected(script);
    expect(result.speech).toHaveLength(truth.length);
    result.speech.forEach((span, i) => {
      expect(Math.abs(span.start - (truth[i]?.start ?? 0))).toBeLessThanOrEqual(100);
      expect(Math.abs(span.end - (truth[i]?.end ?? 0))).toBeLessThanOrEqual(100);
    });
  });

  test('bridges a breath shorter than 200 ms but keeps a 400 ms pause', () => {
    const result = vad.detect(
      pcm([
        { kind: 'speech', ms: 1_000 },
        { kind: 'silence', ms: 120 },
        { kind: 'speech', ms: 1_000 },
        { kind: 'silence', ms: 450 },
        { kind: 'speech', ms: 1_000 },
      ]),
    );
    expect(result.speech).toHaveLength(2);
    const gaps = silences(result, 300);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.end).toBeGreaterThan(gaps[0]?.start ?? Infinity);
  });

  test('reads 16-bit PCM the same as float PCM', () => {
    const script: SynthSpan[] = [
      { kind: 'silence', ms: 500 },
      { kind: 'speech', ms: 1_000 },
      { kind: 'silence', ms: 500 },
    ];
    const float = synthSpeechPcm(script, { seed: 'int16' });
    const a = vad.detect({ samples: float, sampleRate: SYNTH_SAMPLE_RATE });
    const b = vad.detect({ samples: toInt16Pcm(float), sampleRate: SYNTH_SAMPLE_RATE });
    expect(b.speech).toEqual(a.speech);
  });

  test('adapts to a noisy background (car noise at −35 dBFS)', () => {
    const script: SynthSpan[] = [
      { kind: 'silence', ms: 1_000 },
      { kind: 'speech', ms: 2_000 },
      { kind: 'silence', ms: 1_000 },
    ];
    const result = vad.detect({
      samples: synthSpeechPcm(script, { seed: 'car', noiseDb: -35, speechDb: -12 }),
      sampleRate: SYNTH_SAMPLE_RATE,
    });
    expect(result.speech).toHaveLength(1);
    expect(Math.abs((result.speech[0]?.start ?? 0) - 1_000)).toBeLessThanOrEqual(100);
  });

  test('a recording with no pauses is all speech', () => {
    const result = vad.detect(pcm([{ kind: 'speech', ms: 3_000 }]));
    expect(result.speechMs).toBeGreaterThanOrEqual(2_900);
  });

  test('a silent recording has no speech and is empty audio', () => {
    const result = vad.detect(pcm([{ kind: 'silence', ms: 5_000 }]));
    expect(result.speech).toEqual([]);
    expect(isEmptyAudio(result)).toBe(true);
  });

  test('speech under 0.5 s is empty audio; 0.6 s is not', () => {
    const short = vad.detect(
      pcm([
        { kind: 'silence', ms: 2_000 },
        { kind: 'speech', ms: 300 },
        { kind: 'silence', ms: 2_000 },
      ]),
    );
    expect(short.speechMs).toBeGreaterThan(0);
    expect(isEmptyAudio(short)).toBe(true);
    const enough = vad.detect(
      pcm([
        { kind: 'silence', ms: 2_000 },
        { kind: 'speech', ms: 600 },
        { kind: 'silence', ms: 2_000 },
      ]),
    );
    expect(isEmptyAudio(enough)).toBe(false);
  });

  test.each([-35, -40, -25])(
    'steady noise at %i dBFS alone is no speech, so the recording is empty',
    (noiseDb) => {
      const result = vad.detect({
        samples: synthSpeechPcm([{ kind: 'silence', ms: 60_000 }], {
          seed: `noise${noiseDb}`,
          noiseDb,
        }),
        sampleRate: SYNTH_SAMPLE_RATE,
      });
      expect(result.speech).toEqual([]);
      expect(isEmptyAudio(result)).toBe(true);
    },
  );

  test('5 s of speech in 10 min of −40 dBFS noise is found as speech with pauses around it', () => {
    const script: SynthSpan[] = [
      { kind: 'silence', ms: 300_000 },
      { kind: 'speech', ms: 5_000 },
      { kind: 'silence', ms: 300_000 },
    ];
    const result = vad.detect({
      samples: synthSpeechPcm(script, { seed: 'needle', noiseDb: -40, speechDb: -15 }),
      sampleRate: SYNTH_SAMPLE_RATE,
    });
    expect(result.speech).toHaveLength(1);
    expect(Math.abs((result.speech[0]?.start ?? 0) - 300_000)).toBeLessThanOrEqual(150);
    expect(Math.abs((result.speech[0]?.end ?? 0) - 305_000)).toBeLessThanOrEqual(150);
    expect(isEmptyAudio(result)).toBe(false);
    expect(silences(result, 400)).toHaveLength(2);
  });

  test('drops a click shorter than 80 ms', () => {
    const result = vad.detect(
      pcm([
        { kind: 'silence', ms: 1_000 },
        { kind: 'speech', ms: 40 },
        { kind: 'silence', ms: 1_000 },
        { kind: 'speech', ms: 1_000 },
      ]),
    );
    expect(result.speech).toHaveLength(1);
  });

  test('an empty buffer is zero length with no speech', () => {
    const result = vad.detect({ samples: new Float32Array(0), sampleRate: SYNTH_SAMPLE_RATE });
    expect(result).toEqual({ durationMs: 0, speech: [], speechMs: 0 });
  });

  test('rejects a missing sample rate', () => {
    expect(() => vad.detect({ samples: new Float32Array(10), sampleRate: 0 })).toThrow(RangeError);
  });
});

describe('silences', () => {
  test('lists the lead-in, the gaps and the tail, filtered by length', () => {
    const result = {
      durationMs: 10_000,
      speech: [
        { start: 1_000, end: 3_000 },
        { start: 3_200, end: 6_000 },
        { start: 7_000, end: 9_500 },
      ],
    };
    expect(silences(result)).toEqual([
      { start: 0, end: 1_000 },
      { start: 3_000, end: 3_200 },
      { start: 6_000, end: 7_000 },
      { start: 9_500, end: 10_000 },
    ]);
    expect(silences(result, 400)).toEqual([
      { start: 0, end: 1_000 },
      { start: 6_000, end: 7_000 },
      { start: 9_500, end: 10_000 },
    ]);
  });
});
