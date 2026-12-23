// SPDX-License-Identifier: AGPL-3.0-only
import { FakeClock } from '@dawwen/testing';
import { expect, test } from 'vitest';
import { SlidingWindowLimiter } from './limiter.js';

test('allows the maximum per window, then says when to retry', () => {
  const clock = new FakeClock('2026-12-23T10:00:00Z');
  const limiter = new SlidingWindowLimiter({ max: 3, windowSeconds: 60 });
  for (let n = 0; n < 3; n += 1) {
    expect(limiter.take('a', clock.now()).allowed).toBe(true);
    clock.advance({ seconds: 10 });
  }
  expect(limiter.take('a', clock.now())).toEqual({ allowed: false, retryAfterSeconds: 30 });
  expect(limiter.take('b', clock.now()).allowed).toBe(true);
  clock.advance({ seconds: 30 });
  expect(limiter.take('a', clock.now()).allowed).toBe(true);
  expect(limiter.take('a', clock.now()).allowed).toBe(false);
});

test('a refused request does not extend the wait', () => {
  const clock = new FakeClock('2026-12-23T10:00:00Z');
  const limiter = new SlidingWindowLimiter({ max: 1, windowSeconds: 60 });
  limiter.take('a', clock.now());
  for (let n = 0; n < 5; n += 1) {
    clock.advance({ seconds: 10 });
    expect(limiter.take('a', clock.now()).allowed).toBe(false);
  }
  clock.advance({ seconds: 11 });
  expect(limiter.take('a', clock.now()).allowed).toBe(true);
});

test('forgets keys whose requests are old', () => {
  const clock = new FakeClock('2026-12-23T10:00:00Z');
  const limiter = new SlidingWindowLimiter({ max: 1, windowSeconds: 60 });
  for (let n = 0; n < 10_000; n += 1) limiter.take(`k${n}`, clock.now());
  clock.advance({ seconds: 61 });
  limiter.take('new', clock.now());
  expect(limiter.take('k1', clock.now()).allowed).toBe(true);
});
