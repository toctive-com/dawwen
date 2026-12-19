// SPDX-License-Identifier: AGPL-3.0-only
import { createLogger } from '@dawwen/observability';
import { Test } from '@nestjs/testing';
import { PgBoss } from 'pg-boss';
import { expect, test, vi } from 'vitest';
import { envSchema } from './env.js';
import { WorkerModule } from './worker.module.js';

const DATABASE_URL = 'postgres://worker@localhost:5432/dawwen';

test('starts the job queue on boot and drains it on shutdown', async () => {
  let output = '';
  const log = createLogger({
    service: 'worker',
    level: 'info',
    destination: { write: (line) => void (output += line) },
  });
  const onStopped = vi.fn(() => Promise.resolve());
  const boss = { on: vi.fn(), start: vi.fn(), stop: vi.fn() };
  const module = await Test.createTestingModule({
    imports: [WorkerModule.forRoot({ DATABASE_URL }, log, onStopped)],
  })
    .overrideProvider(PgBoss)
    .useValue(boss)
    .compile();
  module.useLogger(false);

  await module.init();
  expect(boss.start).toHaveBeenCalledOnce();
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

test('requires a Postgres DATABASE_URL', () => {
  expect(envSchema.safeParse({ DATABASE_URL }).success).toBe(true);
  expect(envSchema.safeParse({}).success).toBe(false);
  expect(envSchema.safeParse({ DATABASE_URL: 'https://example.com' }).success).toBe(false);
});
