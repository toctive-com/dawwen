// SPDX-License-Identifier: AGPL-3.0-only
import { migrate } from '@dawwen/db';
import { NestFactory } from '@nestjs/core';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { WorkerModule } from './worker.module.js';

let postgres: TestPostgres;
beforeAll(async () => {
  postgres = await startPostgres();
}, 120_000);
afterAll(() => postgres.stop());

const createWorker = (DATABASE_URL: string) =>
  NestFactory.createApplicationContext(WorkerModule.forRoot({ DATABASE_URL, AI_FAKE: true }), {
    logger: false,
    abortOnError: false,
  });

test('refuses to start before the migrate service has created the job schema', async () => {
  await expect(createWorker((await postgres.createDatabase()).appUrl)).rejects.toThrow();
});

test('runs a job on a migrated database', async () => {
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);

  const worker = await createWorker(appUrl);
  const boss = worker.get(PgBoss);
  await boss.createQueue('demo');
  const received = new Promise((resolve) => {
    void boss.work('demo', { pollingIntervalSeconds: 0.5 }, ([job]) => {
      resolve(job?.data);
      return Promise.resolve();
    });
  });
  await boss.send('demo', { captureId: 'c1' });
  await expect(received).resolves.toEqual({ captureId: 'c1' });
  await worker.close();
}, 30_000);
