// SPDX-License-Identifier: AGPL-3.0-only
import { setTimeout } from 'node:timers/promises';
import { migrate } from '@dawwen/db';
import {
  createLogger,
  startTelemetry,
  withJobSpan,
  withProviderSpan,
  withSpan,
  withStageSpan,
  withTraceparent,
} from '@dawwen/observability';
import { NestFactory } from '@nestjs/core';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { CONTAINER_STOP_MS, findPrivateTexts, PRIVATE_TEXTS } from '@dawwen/testing';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import {
  startPostgres,
  type TestDatabase,
  type TestPostgres,
  type TestTemplate,
} from '@dawwen/testing/postgres';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest';
import { readQueues } from './queues.js';
import { WorkerModule } from './worker.module.js';

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});
let postgres: TestPostgres;
/** Migrated once: a migration from nothing took most of a test's timeout on a busy CI runner. */
let migrated: TestTemplate;
beforeAll(async () => {
  postgres = await startPostgres();
  migrated = await postgres.createTemplate(({ ownerUrl }) => migrate(ownerUrl));
}, 120_000);
afterAll(() => postgres.stop(), CONTAINER_STOP_MS);

/**
 * Runs `close` once: when the test calls it, or when the test ends without having called it. A test that fails or times
 * out would otherwise leave its worker polling and its telemetry installed, and the tests after it fail as well.
 */
function closeAtEnd(close: () => Promise<void>): () => Promise<void> {
  let closing: Promise<void> | undefined;
  const once = () => (closing ??= close());
  onTestFinished(once);
  return once;
}

const createWorker = ({ appUrl, opsUrl }: TestDatabase) =>
  NestFactory.createApplicationContext(
    WorkerModule.forRoot({ DATABASE_URL: appUrl, OPS_DATABASE_URL: opsUrl }, log),
    { logger: false, abortOnError: false },
  );

async function startWorker(database: TestDatabase) {
  const worker = await createWorker(database);
  return { boss: worker.get(PgBoss), close: closeAtEnd(() => worker.close()) };
}

const startTestTelemetry = (
  options: Omit<Parameters<typeof startTelemetry>[0], 'service' | 'environment'>,
) => closeAtEnd(startTelemetry({ service: 'worker', environment: 'development', ...options }));

test('refuses to start before the migrate service has created the job schema', async () => {
  await expect(createWorker(await postgres.createDatabase())).rejects.toThrow();
});

test('runs a job on a migrated database', async () => {
  const worker = await startWorker(await migrated.createDatabase());
  const { boss } = worker;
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

test('measures the queues with the rights of the worker', async () => {
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
  const stopTelemetry = startTestTelemetry({ reader });
  const worker = await startWorker(await migrated.createDatabase());
  const { boss } = worker;
  await boss.createQueue('demo');
  await boss.createQueue('empty');
  const sent = Date.now();
  for (const startAfter of [0, 0, 3600]) await boss.send('demo', {}, { startAfter });
  await boss.fetch('demo');
  await setTimeout(1100);

  const states = await readQueues(boss);
  // The age counts from the send, so it is at least the wait and at most the time since the first send.
  const upTo = (Date.now() - sent) / 1000;
  const demo = states.filter(({ name }) => ['demo', 'empty'].includes(name));
  expect(demo.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([
    {
      name: 'demo',
      ready: 1,
      active: 1,
      oldest_seconds: expect.toSatisfy((age: number) => age >= 1 && age <= upTo) as number,
    },
    { name: 'empty', ready: 0, active: 0, oldest_seconds: 0 },
  ]);

  await reader.forceFlush();
  const names = exporter
    .getMetrics()
    .flatMap(({ scopeMetrics }) => scopeMetrics.flatMap(({ metrics }) => metrics))
    .map(({ descriptor }) => descriptor.name);
  expect(names).toEqual(
    expect.arrayContaining(['dawwen.queue.ready', 'dawwen.queue.active', 'dawwen.queue.oldest']),
  );
  output = '';
  await worker.close();
  await stopTelemetry();
  // The last metrics did not ask the closed queue.
  expect(output).not.toContain('Queues could not be measured');
}, 30_000);

test('one trace runs from the request through the queue to the provider', async () => {
  const stopTelemetry = startTestTelemetry({});
  const worker = await startWorker(await migrated.createDatabase());
  const { boss } = worker;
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
  await stopTelemetry();
}, 30_000);

test('[F0.8-AC2] a run on a note with personal data leaves nothing of it in logs and traces', async () => {
  const exporter = new InMemorySpanExporter();
  const stopTelemetry = startTestTelemetry({ exporter });
  const worker = await startWorker(await migrated.createDatabase());
  const { boss } = worker;
  await boss.createQueue('capture.process', { retryLimit: 0 });
  output = '';

  const transcript = Object.values(PRIVATE_TEXTS).join(' ');
  const id = await boss.send('capture.process', { capture_id: 'c1', transcript });
  await boss.work<{ transcript: string }>(
    'capture.process',
    { pollingIntervalSeconds: 0.5 },
    async ([job]) => {
      if (!job) return;
      await withJobSpan('capture.process', job, async () => {
        try {
          await withStageSpan('extract', {}, () =>
            withProviderSpan({ provider: 'fake' }, async () => {
              // The database repeats the text in its message.
              await boss.getDb().executeSql('SELECT $1::int', [job.data.transcript]);
            }),
          );
        } catch (error) {
          log.error('Stage failed', { stage: 'extract', error });
          throw error;
        }
      });
    },
  );
  await expect
    .poll(async () => (await boss.findJobs('capture.process', { id: id ?? '' }))[0]?.state, {
      timeout: 10_000,
    })
    .toBe('failed');
  await worker.close();

  expect(output).toContain('"code":"22P02"');
  const spans = exporter
    .getFinishedSpans()
    .map(({ name, attributes, events, status }) => ({ name, attributes, events, status }));
  // The job library adds spans of its own, which are checked too.
  expect(spans.map(({ name }) => name)).toEqual(
    expect.arrayContaining(['call fake', 'stage extract', 'job capture.process']),
  );
  expect(findPrivateTexts(output + JSON.stringify(spans))).toEqual([]);
  await stopTelemetry();
}, 30_000);

test('the nightly sweep runs as its own role, one at a time, with three tries and a place for failures', async () => {
  const database = await migrated.createDatabase();
  output = '';
  // Two workers, as during a deployment.
  const workers = [await startWorker(database), await startWorker(database)];
  const boss = workers[0]?.boss;
  if (!boss) throw new Error('No worker');
  expect(await boss.getSchedules('sync.window_sweep')).toMatchObject([
    { cron: '30 3 * * *', timezone: 'Africa/Cairo' },
  ]);
  expect(await boss.getQueue('sync.window_sweep')).toMatchObject({
    policy: 'singleton',
    retryLimit: 2,
    expireInSeconds: 3600,
    deadLetter: 'dead_letters',
  });
  expect(await boss.getQueue('dead_letters')).toMatchObject({ retentionSeconds: 90 * 86_400 });
  const id = (await boss.send('sync.window_sweep')) ?? '';
  await expect
    .poll(async () => (await boss.findJobs('sync.window_sweep', { id }))[0]?.state, {
      timeout: 10_000,
    })
    .toBe('completed');
  expect(output).toContain('Windows swept');
  await Promise.all(workers.map((worker) => worker.close()));
}, 30_000);
