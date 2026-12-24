// SPDX-License-Identifier: AGPL-3.0-only
import type { Logger } from '@dawwen/observability';
import { expect, test, vi } from 'vitest';
import type { SpoolClient } from './spool-client.js';
import { SpoolSweeper } from './spool-sweeper.js';

const logger = () =>
  ({ info: vi.fn(), warn: vi.fn() }) as unknown as Logger & {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
  };

test('sweeps at the start and every 15 minutes, and stops with the worker', async () => {
  vi.useFakeTimers();
  try {
    const sweep = vi.fn().mockResolvedValueOnce(2).mockResolvedValue(0);
    const log = logger();
    const sweeper = new SpoolSweeper({ sweep } as unknown as SpoolClient, log);
    sweeper.onApplicationBootstrap();
    await vi.waitFor(() =>
      expect(log.info).toHaveBeenCalledWith('Stale spool entries removed', { count: 2 }),
    );
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    expect(sweep).toHaveBeenCalledTimes(2);
    sweeper.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(sweep).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test('a failed sweep is a warning, not a crash', async () => {
  const log = logger();
  const sweeper = new SpoolSweeper(
    { sweep: () => Promise.reject(new Error('EACCES')) } as unknown as SpoolClient,
    log,
  );
  await sweeper.sweep();
  const [message, fields] = log.warn.mock.calls[0] as [string, { error: unknown }];
  expect(message).toBe('Spool sweep failed');
  expect(fields.error).toBeInstanceOf(Error);
});
