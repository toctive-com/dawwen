// SPDX-License-Identifier: AGPL-3.0-only
// Polling with a deadline, so that a scenario measures how long a service took to come back instead of sleeping.

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export class Timeout extends Error {
  constructor(
    readonly what: string,
    readonly ms: number,
    readonly last: unknown,
  ) {
    super(
      `${what}: not within ${Math.round(ms / 1000)} s${last === undefined ? '' : ` (last: ${describe(last)})`}`,
    );
  }
}

function describe(value: unknown): string {
  if (value instanceof Error) return value.message.split('\n')[0] ?? value.message;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export interface WaitOptions {
  /** What is awaited, for the message of a timeout. */
  what: string;
  timeoutMs: number;
  intervalMs?: number;
  clock?: Clock;
}

/**
 * Calls `probe` until it returns something other than `undefined` or `false`, and returns that with the time it took.
 * A probe that throws counts as "not yet"; the last error is in the timeout's message.
 */
export async function waitFor<T>(
  probe: () => T | undefined | false | Promise<T | undefined | false>,
  { what, timeoutMs, intervalMs = 1000, clock = realClock }: WaitOptions,
): Promise<{ value: T; ms: number }> {
  const start = clock.now();
  let last: unknown;
  for (;;) {
    try {
      const value = await probe();
      if (value !== undefined && value !== false) return { value, ms: clock.now() - start };
      last = value;
    } catch (error) {
      last = error;
    }
    if (clock.now() - start >= timeoutMs) throw new Timeout(what, timeoutMs, last);
    await clock.sleep(intervalMs);
  }
}

/** Waits the whole time and fails as soon as `probe` does: for what must hold throughout a fault. */
export async function holdsFor(
  probe: () => boolean | Promise<boolean>,
  { what, timeoutMs: durationMs, intervalMs = 1000, clock = realClock }: WaitOptions,
): Promise<number> {
  const start = clock.now();
  let checks = 0;
  while (clock.now() - start < durationMs) {
    if (!(await probe()))
      throw new Error(`${what}: broke after ${Math.round((clock.now() - start) / 1000)} s`);
    checks += 1;
    await clock.sleep(intervalMs);
  }
  return checks;
}
