// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { SYNTH_SAMPLE_RATE, synthSpeechPcm, toInt16Pcm } from './synthetic-speech.js';

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, x) => sum + x * x, 0) / s.length);

test('follows the script: length, loud speech, quiet silence', () => {
  const pcm = synthSpeechPcm([
    { kind: 'silence', ms: 500 },
    { kind: 'speech', ms: 500 },
  ]);
  expect(pcm.length).toBe(SYNTH_SAMPLE_RATE);
  const silence = rms(pcm.subarray(0, 8_000));
  const speech = rms(pcm.subarray(8_000));
  expect(20 * Math.log10(speech / silence)).toBeGreaterThan(30);
});

test('the same seed gives the same samples; another seed does not', () => {
  const script = [{ kind: 'speech' as const, ms: 100 }];
  expect(synthSpeechPcm(script, { seed: 'a' })).toEqual(synthSpeechPcm(script, { seed: 'a' }));
  expect(synthSpeechPcm(script, { seed: 'a' })).not.toEqual(synthSpeechPcm(script, { seed: 'b' }));
});

test('converts to 16-bit PCM with clipping', () => {
  expect(Array.from(toInt16Pcm(Float32Array.from([0, 1, -1, 2])))).toEqual([
    0, 32_767, -32_767, 32_767,
  ]);
});
