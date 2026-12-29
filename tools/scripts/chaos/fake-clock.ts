// SPDX-License-Identifier: AGPL-3.0-only
// For tests: a clock that moves only when someone sleeps.
import type { Clock } from './wait.ts';

export function fakeClock(start = 0): Clock & { slept: number[] } {
  let now = start;
  const slept: number[] = [];
  return {
    slept,
    now: () => now,
    sleep: (ms) => {
      slept.push(ms);
      now += ms;
      return Promise.resolve();
    },
  };
}
