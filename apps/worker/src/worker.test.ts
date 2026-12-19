// SPDX-License-Identifier: AGPL-3.0-only
import { Test } from '@nestjs/testing';
import { PgBoss } from 'pg-boss';
import { expect, test, vi } from 'vitest';
import { envSchema } from './env.js';
import { WorkerModule } from './worker.module.js';

const DATABASE_URL = 'postgres://worker@localhost:5432/dawwen';

test('starts the job queue on boot and drains it on shutdown', async () => {
  const boss = { on: vi.fn(), start: vi.fn(), stop: vi.fn() };
  const module = await Test.createTestingModule({
    imports: [WorkerModule.forRoot({ DATABASE_URL, AI_FAKE: true })],
  })
    .overrideProvider(PgBoss)
    .useValue(boss)
    .compile();
  module.useLogger(false);

  await module.init();
  expect(boss.start).toHaveBeenCalledOnce();
  // Without an 'error' listener, a database hiccup would crash the process.
  expect(boss.on).toHaveBeenCalledWith('error', expect.any(Function));
  expect(boss.stop).not.toHaveBeenCalled();

  await module.close();
  expect(boss.stop).toHaveBeenCalledWith({ graceful: true, timeout: 60_000 });
});

test('requires a Postgres DATABASE_URL', () => {
  expect(envSchema.safeParse({ DATABASE_URL }).success).toBe(true);
  expect(envSchema.safeParse({}).success).toBe(false);
  expect(envSchema.safeParse({ DATABASE_URL: 'https://example.com' }).success).toBe(false);
});
