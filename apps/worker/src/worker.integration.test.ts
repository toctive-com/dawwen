// SPDX-License-Identifier: AGPL-3.0-only
import { migrate } from '@dawwen/db';
import {
  createLogger,
  startTracing,
  withJobSpan,
  withProviderSpan,
  withSpan,
  withTraceparent,
} from '@dawwen/observability';
import { NestFactory } from '@nestjs/core';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { WorkerModule } from './worker.module.js';

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});
let postgres: TestPostgres;
beforeAll(async () => {
  postgres = await startPostgres();
}, 120_000);
afterAll(() => postgres.stop());

const createWorker = (DATABASE_URL: string) =>
  NestFactory.createApplicationContext(WorkerModule.forRoot({ DATABASE_URL }, log), {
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

test('one trace runs from the request through the queue to the provider', async () => {
  const stopTracing = startTracing({ service: 'worker', environment: 'development' });
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  const worker = await createWorker(appUrl);
  const boss = worker.get(PgBoss);
  await boss.createQueue('demo');
  const inProvider = new Promise<string>((resolve) => {
    void boss.work('demo', { pollingIntervalSeconds: 0.5 }, async ([job]) => {
      if (!job) return;
      await withJobSpan('demo', job, () =>
        withProviderSpan({ provider: 'fake', task_key: 'extract.items' }, (span) => {
          log.info('Provider answered');
          resolve(span.spanContext().traceId);
          return Promise.resolve();
        }),
      );
    });
  });
  const inRequest = await withSpan('POST /v1/captures', {}, async (span) => {
    await boss.send('demo', withTraceparent({ capture_id: 'c1' }));
    return span.spanContext().traceId;
  });
  expect(await inProvider).toBe(inRequest);
  const line = output.split('\n').find((text) => text.includes('Provider answered'));
  expect(JSON.parse(line ?? '{}')).toMatchObject({
    trace_id: inRequest,
    queue: 'demo',
    capture_id: 'c1',
    provider: 'fake',
  });
  await worker.close();
  await stopTracing();
}, 30_000);
