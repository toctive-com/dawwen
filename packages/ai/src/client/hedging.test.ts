// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createHedging } from './hedging.js';

const TASK = 'extract.items';
const MODEL = 'google/gemini-3.8-flash';

function withClock(start: string) {
  let now = Date.parse(start);
  return {
    now: () => now,
    set: (time: string) => {
      now = Date.parse(time);
    },
  };
}

describe('the p90', () => {
  test('is the nearest rank of the latencies of the task and model', () => {
    const hedging = createHedging({ minSamples: 10 });
    for (let ms = 1000; ms <= 10_000; ms += 1000) hedging.observe(TASK, MODEL, ms);
    expect(hedging.delayMs(TASK, MODEL)).toBe(9000);
    expect(hedging.delayMs(TASK, 'other/model')).toBeUndefined();
    expect(hedging.delayMs('stt.transcribe', MODEL)).toBeUndefined();
  });

  test('is not known with fewer latencies than the minimum', () => {
    const hedging = createHedging({ minSamples: 3 });
    hedging.observe(TASK, MODEL, 5000);
    hedging.observe(TASK, MODEL, 5000);
    expect(hedging.delayMs(TASK, MODEL)).toBeUndefined();
    hedging.observe(TASK, MODEL, 5000);
    expect(hedging.delayMs(TASK, MODEL)).toBe(5000);
  });

  test('is at least 2 s', () => {
    const hedging = createHedging({ minSamples: 1 });
    hedging.observe(TASK, MODEL, 300);
    expect(hedging.delayMs(TASK, MODEL)).toBe(2000);
  });

  test('follows the newest latencies only', () => {
    const hedging = createHedging({ minSamples: 1, window: 3 });
    for (const ms of [9000, 9000, 9000, 3000, 3000, 3000]) hedging.observe(TASK, MODEL, ms);
    expect(hedging.delayMs(TASK, MODEL)).toBe(3000);
  });

  test('ignores latencies that are not numbers of milliseconds', () => {
    const hedging = createHedging({ minSamples: 1 });
    hedging.observe(TASK, MODEL, Number.NaN);
    hedging.observe(TASK, MODEL, -1);
    expect(hedging.delayMs(TASK, MODEL)).toBeUndefined();
  });
});

describe('the share of second requests', () => {
  test('is at most 10 % of the calls of the task on a day', () => {
    const hedging = createHedging();
    let granted = 0;
    for (let call = 0; call < 100; call += 1) {
      hedging.call(TASK);
      if (hedging.claim(TASK)) granted += 1;
    }
    expect(granted).toBe(10);
    // Another task has its own share.
    for (let call = 0; call < 10; call += 1) hedging.call('stt.transcribe');
    expect(hedging.claim('stt.transcribe')).toBe(true);
  });

  test('begins again on the next day of Cairo', () => {
    const clock = withClock('2026-12-29T21:00:00Z');
    const hedging = createHedging({ now: clock.now });
    for (let call = 0; call < 10; call += 1) hedging.call(TASK);
    expect(hedging.claim(TASK)).toBe(true);
    expect(hedging.claim(TASK)).toBe(false);
    // 22:00 UTC is midnight in Cairo (UTC+2).
    clock.set('2026-12-29T22:00:00Z');
    for (let call = 0; call < 10; call += 1) hedging.call(TASK);
    expect(hedging.claim(TASK)).toBe(true);
  });

  test('starts from what ai_usage says of today', () => {
    const hedging = createHedging({ minSamples: 2 });
    hedging.seed({
      latencies: [
        { task: TASK, model: MODEL, latencyMs: 4000 },
        { task: TASK, model: MODEL, latencyMs: 6000 },
      ],
      today: [{ task: TASK, calls: 29, hedged: 3 }],
    });
    expect(hedging.delayMs(TASK, MODEL)).toBe(6000);
    hedging.call(TASK);
    expect(hedging.claim(TASK)).toBe(false);
    for (let call = 0; call < 10; call += 1) hedging.call(TASK);
    expect(hedging.claim(TASK)).toBe(true);
  });
});
