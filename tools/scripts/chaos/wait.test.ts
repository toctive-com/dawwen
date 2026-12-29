// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { fakeClock } from './fake-clock.ts';
import { holdsFor, Timeout, waitFor } from './wait.ts';

describe('waitFor', () => {
  test('returns the first answer and how long it took', async () => {
    const clock = fakeClock();
    const answers = [undefined, false, 'up'];
    const result = await waitFor(() => answers.shift(), {
      what: 'x',
      timeoutMs: 10_000,
      intervalMs: 500,
      clock,
    });
    expect(result).toEqual({ value: 'up', ms: 1000 });
  });

  test('a probe that throws counts as not yet', async () => {
    const clock = fakeClock();
    let calls = 0;
    const result = await waitFor(
      () => {
        calls += 1;
        if (calls < 3) throw new Error('connection refused');
        return true;
      },
      { what: 'x', timeoutMs: 10_000, clock },
    );
    expect(result.value).toBe(true);
  });

  test('gives up after the timeout with what it waited for and the last error', async () => {
    const clock = fakeClock();
    const waiting = waitFor(
      () => {
        throw new Error('connection refused\nstack');
      },
      { what: 'Postgres healthy', timeoutMs: 5000, clock },
    );
    await expect(waiting).rejects.toThrow(Timeout);
    await expect(waiting).rejects.toThrow(
      'Postgres healthy: not within 5 s (last: connection refused)',
    );
  });
});

describe('holdsFor', () => {
  test('checks again and again for the whole time', async () => {
    const clock = fakeClock();
    expect(
      await holdsFor(() => true, { what: 'x', timeoutMs: 3000, intervalMs: 1000, clock }),
    ).toBe(3);
  });

  test('fails as soon as the probe does', async () => {
    const clock = fakeClock();
    const answers = [true, true, false];
    await expect(
      holdsFor(() => answers.shift() ?? true, {
        what: 'writes',
        timeoutMs: 10_000,
        intervalMs: 1000,
        clock,
      }),
    ).rejects.toThrow('writes: broke after 2 s');
  });
});
