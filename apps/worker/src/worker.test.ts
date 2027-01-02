// SPDX-License-Identifier: AGPL-3.0-only
import { createLogger } from '@dawwen/observability';
import { Test } from '@nestjs/testing';
import { PgBoss } from 'pg-boss';
import { expect, test, vi } from 'vitest';
import { envSchema } from './env.js';
import { WorkerModule } from './worker.module.js';

const DATABASE_URL = 'postgres://worker@localhost:5432/dawwen';
const OPS_DATABASE_URL = 'postgres://ops@localhost:5432/dawwen';

test('starts the job queue on boot and drains it on shutdown', async () => {
  let output = '';
  const log = createLogger({
    service: 'worker',
    level: 'info',
    destination: { write: (line) => void (output += line) },
  });
  const onStopped = vi.fn(() => Promise.resolve());
  const boss = {
    on: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    createQueue: vi.fn(),
    updateQueue: vi.fn(),
    work: vi.fn(),
    schedule: vi.fn(),
    unschedule: vi.fn(),
    send: vi.fn(),
  };
  const module = await Test.createTestingModule({
    imports: [WorkerModule.forRoot({ DATABASE_URL, OPS_DATABASE_URL }, log, onStopped)],
  })
    .overrideProvider(PgBoss)
    .useValue(boss)
    .compile();
  module.useLogger(false);

  await module.init();
  expect(boss.start).toHaveBeenCalledOnce();
  // The nightly jobs need a queue that runs.
  expect(boss.start.mock.invocationCallOrder[0]).toBeLessThan(
    boss.createQueue.mock.invocationCallOrder[0] ?? 0,
  );
  expect(boss.schedule).toHaveBeenCalledWith('sync.window_sweep', '30 3 * * *', null, {
    tz: 'Africa/Cairo',
  });
  expect(boss.schedule).toHaveBeenCalledWith('search.dirty_sweep', '* * * * *', null, {
    tz: 'Africa/Cairo',
  });
  // Waiting agent confirmations past their 24 h window (T3.4-02).
  expect(boss.createQueue).toHaveBeenCalledWith('agent.confirmations_expire', {
    policy: 'stately',
  });
  expect(boss.schedule).toHaveBeenCalledWith('agent.confirmations_expire', '*/5 * * * *', null, {
    tz: 'Africa/Cairo',
  });
  expect(boss.schedule).toHaveBeenCalledWith('ai.usage.rollup', '5 * * * *', null, {
    tz: 'Africa/Cairo',
  });
  // Nudge runs (T3.7-02): per user after a settings change, and for everyone every hour and once on boot.
  expect(boss.createQueue).toHaveBeenCalledWith('nudge.materialize', { policy: 'stately' });
  expect(boss.schedule).toHaveBeenCalledWith('nudge.materialize_sweep', '17 * * * *', null, {
    tz: 'Africa/Cairo',
  });
  expect(boss.send).toHaveBeenCalledWith('nudge.materialize_sweep', {}, { singletonKey: 'boot' });
  // Moves `people.last_interaction_at` (T3.6-04), with the policy that the senders create the queue with.
  expect(boss.createQueue).toHaveBeenCalledWith('people.interaction', { policy: 'standard' });
  expect(boss.work).toHaveBeenCalledWith(
    'people.interaction',
    { pollingIntervalSeconds: 2 },
    expect.any(Function),
  );
  // No management key: no reconciliation with OpenRouter, and an old schedule of it is removed.
  expect(boss.unschedule).toHaveBeenCalledWith('ai.cost.reconcile');
  // Without an 'error' listener, a database hiccup would crash the process.
  expect(boss.on).toHaveBeenCalledWith('error', expect.any(Function));
  // Database errors can quote the data of a job.
  const onError = boss.on.mock.calls[0]?.[1] as (error: Error) => void;
  onError(new Error('call Mona'));
  expect(output).toContain('Job queue error');
  expect(output).not.toContain('Mona');
  expect(boss.stop).not.toHaveBeenCalled();
  expect(onStopped).not.toHaveBeenCalled();

  await module.close();
  expect(boss.stop).toHaveBeenCalledWith({ graceful: true, timeout: 60_000 });
  expect(onStopped).toHaveBeenCalledOnce();
});

test('requires the addresses of the database for both roles', () => {
  expect(envSchema.safeParse({ DATABASE_URL, OPS_DATABASE_URL }).success).toBe(true);
  expect(envSchema.safeParse({ DATABASE_URL }).success).toBe(false);
  expect(envSchema.safeParse({}).success).toBe(false);
  expect(
    envSchema.safeParse({ DATABASE_URL: 'https://example.com', OPS_DATABASE_URL }).success,
  ).toBe(false);
});
