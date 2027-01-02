// SPDX-License-Identifier: AGPL-3.0-only
import {
  AggregationTemporality,
  type Histogram,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { temporalityOf } from './metrics.js';
import { measure, observeQueues, startTelemetry, withJobSpan, withStageSpan } from './index.js';

let exporter: InMemoryMetricExporter;
let reader: PeriodicExportingMetricReader;
let stop: () => Promise<void>;
beforeEach(() => {
  exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  exporter.selectAggregationTemporality = temporalityOf;
  reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
  stop = startTelemetry({ service: 'test', environment: 'test', reader });
});
afterEach(() => stop());

/** The points of one metric, as `[labels, value]`; a histogram gives its count and sum. */
async function pointsOf(name: string) {
  exporter.reset();
  await reader.forceFlush();
  const metrics = exporter
    .getMetrics()
    .flatMap(({ scopeMetrics }) => scopeMetrics.flatMap((scope) => scope.metrics));
  const found = metrics.find(({ descriptor }) => descriptor.name === name);
  return (found?.dataPoints ?? []).map(({ attributes, value }) => {
    if (typeof value === 'number') return [attributes, value];
    const { count, sum } = value as Histogram;
    return [attributes, { count, sum }];
  });
}

test('measures requests by route, method and status', async () => {
  const request = { method: 'GET', route: '/v1/items/:id', status: 200 };
  measure.request({ ...request, seconds: 0.25 });
  measure.request({ ...request, seconds: 0.5 });
  measure.request({ ...request, status: 500, seconds: 1 });
  expect(await pointsOf('http.server.request.duration')).toEqual([
    [request, { count: 2, sum: 0.75 }],
    [
      { ...request, status: 500 },
      { count: 1, sum: 1 },
    ],
  ]);
});

test('measures jobs and stages, also failed ones, without the ids of their fields', async () => {
  const job = { id: 'j1', data: { tenant_id: 't1', capture_id: 'c1' } };
  await withJobSpan('capture.process', job, () =>
    withStageSpan('stt', { capture_id: 'c1' }, () => Promise.resolve()),
  );
  const failing = withJobSpan('capture.process', job, () =>
    withStageSpan('stt', {}, () => Promise.reject(new Error('call Mona'))),
  );
  await expect(failing).rejects.toThrow('call Mona');
  const one = expect.objectContaining({ count: 1 }) as unknown;
  expect(await pointsOf('dawwen.job.duration')).toEqual([
    [{ queue: 'capture.process', outcome: 'done' }, one],
    [{ queue: 'capture.process', outcome: 'failed' }, one],
  ]);
  expect(await pointsOf('dawwen.stage.duration')).toEqual([
    [{ stage: 'stt', outcome: 'done' }, one],
    [{ stage: 'stt', outcome: 'failed' }, one],
  ]);
});

test('measures captures, speech, refused commands and the devices', async () => {
  measure.capture({ outcome: 'done', seconds: 8 });
  measure.speech({ provider: 'fake', model_id: 'fake/stt-1', seconds: 60 });
  measure.speech({ provider: 'fake', model_id: 'fake/stt-1', seconds: 30 });
  measure.syncRejection('E_NOT_FOUND');
  measure.windowFlips({ table: 'action_log', rows: 4 });
  measure.defaultModelsMissing([{ model_id: 'google/gemini-3.8-flash', code: 'model_gone' }]);
  measure.uploadQueue({ waiting: 3, oldest_seconds: 120 });
  expect(await pointsOf('dawwen.capture.duration')).toEqual([
    [{ outcome: 'done' }, { count: 1, sum: 8 }],
  ]);
  expect(await pointsOf('dawwen.sync.window_flips')).toEqual([[{ table: 'action_log' }, 4]]);
  expect(await pointsOf('dawwen.ai.default_models_missing')).toEqual([
    [{ model_id: 'google/gemini-3.8-flash', code: 'model_gone' }, 1],
  ]);
  expect(await pointsOf('dawwen.speech.audio')).toEqual([
    [{ provider: 'fake', model_id: 'fake/stt-1' }, 90],
  ]);
  expect(await pointsOf('dawwen.sync.rejections')).toEqual([[{ code: 'E_NOT_FOUND' }, 1]]);
  expect(await pointsOf('dawwen.client.upload_queue')).toEqual([[{}, { count: 1, sum: 3 }]]);
  expect(await pointsOf('dawwen.client.upload_oldest')).toEqual([[{}, { count: 1, sum: 120 }]]);
});

test('measures the requests to models by task and model, and the second requests', async () => {
  const call = { task_key: 'extract.items', model_id: 'google/gemini-3.8-flash' };
  measure.aiCall({ ...call, outcome: 'done', seconds: 2.5 });
  measure.aiCall({ ...call, outcome: 'done', seconds: 3.5 });
  measure.aiCall({ ...call, outcome: 'failed', seconds: 30 });
  measure.aiHedge({ task_key: 'extract.items', code: 'sent' });
  measure.aiHedge({ task_key: 'extract.items', code: 'sent' });
  measure.aiHedge({ task_key: 'extract.items', code: 'won' });
  measure.aiHedge({ task_key: 'extract.items', code: 'capped' });
  expect(await pointsOf('dawwen.ai.call.duration')).toEqual([
    [
      { ...call, outcome: 'done' },
      { count: 2, sum: 6 },
    ],
    [
      { ...call, outcome: 'failed' },
      { count: 1, sum: 30 },
    ],
  ]);
  expect(await pointsOf('dawwen.ai.hedges')).toEqual([
    [{ task_key: 'extract.items', code: 'sent' }, 2],
    [{ task_key: 'extract.items', code: 'won' }, 1],
    [{ task_key: 'extract.items', code: 'capped' }, 1],
  ]);
});

test('counts the uses of the probe credential by route', async () => {
  measure.probeUse({ route: '/healthz', outcome: 'done' });
  measure.probeUse({ route: '/healthz', outcome: 'done' });
  measure.probeUse({ route: '/v1/auth/session', outcome: 'failed' });
  expect(await pointsOf('dawwen.auth.probe_uses')).toEqual([
    [{ route: '/healthz', outcome: 'done' }, 2],
    [{ route: '/v1/auth/session', outcome: 'failed' }, 1],
  ]);
});

test('[F3.2 Behavior 3a] counts the agent calls with entity arguments by how their handles fared', async () => {
  measure.agentEntityArgs('resolved');
  measure.agentEntityArgs('resolved');
  measure.agentEntityArgs('malformed_id');
  measure.agentEntityArgs('hallucinated_ref');
  expect(await pointsOf('dawwen.agent.entity_args')).toEqual([
    [{ code: 'resolved' }, 2],
    [{ code: 'malformed_id' }, 1],
    [{ code: 'hallucinated_ref' }, 1],
  ]);
});

test('ignores impossible numbers from a device, and limits large ones', async () => {
  for (const waiting of [Number.NaN, Infinity, -1, 1e300]) {
    measure.uploadQueue({ waiting, oldest_seconds: waiting });
  }
  expect(await pointsOf('dawwen.client.upload_queue')).toEqual([[{}, { count: 1, sum: 10_000 }]]);
});

test('a label never carries what somebody wrote', async () => {
  measure.syncRejection('كلّم منى');
  measure.syncRejection('01012345678');
  expect(await pointsOf('dawwen.sync.rejections')).toEqual([[{ code: '[removed]' }, 2]]);
});

test('reads the queues when the metrics are sent, until it is stopped', async () => {
  const read = vi.fn(() =>
    Promise.resolve([{ name: 'demo', ready: 2, active: 1, oldest_seconds: 40 }]),
  );
  const onError = vi.fn();
  const stopObserving = observeQueues(read, onError);
  expect(await pointsOf('dawwen.queue.ready')).toEqual([[{ queue: 'demo' }, 2]]);
  expect(await pointsOf('dawwen.queue.active')).toEqual([[{ queue: 'demo' }, 1]]);
  expect(await pointsOf('dawwen.queue.oldest')).toEqual([[{ queue: 'demo' }, 40]]);

  // A queue that cannot be read gives no value instead of an old one.
  read.mockRejectedValueOnce(new Error('down'));
  expect(await pointsOf('dawwen.queue.ready')).toEqual([]);
  expect(onError).toHaveBeenCalledTimes(1);

  stopObserving();
  read.mockClear();
  expect(await pointsOf('dawwen.queue.ready')).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});

test('a read that hangs does not start more of them', async () => {
  let finish: (states: []) => void = () => undefined;
  const read = vi.fn(() => new Promise<[]>((resolve) => (finish = resolve)));
  const onError = vi.fn();
  observeQueues(read, onError);
  const collect = () => reader.collect({ timeoutMillis: 20 });
  await collect();
  await collect();
  expect(read).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledTimes(1);
  finish([]);
  await Promise.resolve();
  const next = collect();
  finish([]);
  await next;
  expect(read).toHaveBeenCalledTimes(2);
});

test('without a collector nothing is measured and nothing fails', async () => {
  await stop();
  stop = startTelemetry({ service: 'test', environment: 'test' });
  measure.syncRejection('E_NOT_FOUND');
  const read = vi.fn(() => Promise.resolve([]));
  observeQueues(read, () => undefined)();
  expect(read).not.toHaveBeenCalled();
});

test('reports the spend ratio of each budget scope on every read, until the next reconciliation', async () => {
  measure.budgetSpent([
    { scope: 'ai', ratio: 0.82 },
    { scope: 'ops', ratio: 0.1 },
    { scope: 'whatsapp', ratio: Number.NaN },
  ]);
  expect(await pointsOf('dawwen.budget.spent_ratio')).toEqual([
    [{ scope: 'ai' }, 0.82],
    [{ scope: 'ops' }, 0.1],
  ]);
  measure.budgetSpent([{ scope: 'ai', ratio: 1.02 }]);
  expect(await pointsOf('dawwen.budget.spent_ratio')).toEqual([
    [{ scope: 'ai' }, 1.02],
    [{ scope: 'ops' }, 0.1],
  ]);
});

test('reports the cost drift per scope until the next comparison, and ignores broken numbers', async () => {
  measure.costDrift([
    { scope: 'ai', ratio: 0.002 },
    { scope: 'ops', ratio: 0.2 },
    { scope: 'whatsapp', ratio: Number.NaN },
    { scope: 'ai', ratio: -1 },
  ]);
  expect(await pointsOf('dawwen.ai.cost_drift_ratio')).toEqual([
    [{ scope: 'ai' }, 0.002],
    [{ scope: 'ops' }, 0.2],
  ]);
  measure.costDrift([{ scope: 'ops', ratio: 0 }]);
  expect(await pointsOf('dawwen.ai.cost_drift_ratio')).toEqual([
    [{ scope: 'ai' }, 0.002],
    [{ scope: 'ops' }, 0],
  ]);
});

test('reports the missing default models on every read, and 0 for one that is back', async () => {
  const gone = { model_id: 'google/gemini-3.8-flash', code: 'model_gone' };
  measure.defaultModelsMissing([gone]);
  // A gauge, not a counter: it holds from the first report, and on every export until the next check.
  expect(await pointsOf('dawwen.ai.default_models_missing')).toEqual([[gone, 1]]);
  expect(await pointsOf('dawwen.ai.default_models_missing')).toEqual([[gone, 1]]);
  measure.defaultModelsMissing([]);
  expect(await pointsOf('dawwen.ai.default_models_missing')).toEqual([[gone, 0]]);
});

test('reports the backlog of the search index without a tenant, until the next sweep', async () => {
  measure.searchBacklog({ marks: 120, oldest_seconds: 75.5 });
  expect(await pointsOf('dawwen.search.dirty_backlog')).toEqual([[{}, 120]]);
  expect(await pointsOf('dawwen.search.dirty_oldest')).toEqual([[{}, 75.5]]);
  // A gauge: the same value on every export until the next sweep.
  expect(await pointsOf('dawwen.search.dirty_oldest')).toEqual([[{}, 75.5]]);
  // A broken number never replaces a good one.
  measure.searchBacklog({ marks: Number.NaN, oldest_seconds: 3 });
  measure.searchBacklog({ marks: 4, oldest_seconds: -1 });
  expect(await pointsOf('dawwen.search.dirty_backlog')).toEqual([[{}, 120]]);
  measure.searchBacklog({ marks: 0, oldest_seconds: 0 });
  expect(await pointsOf('dawwen.search.dirty_backlog')).toEqual([[{}, 0]]);
  expect(await pointsOf('dawwen.search.dirty_oldest')).toEqual([[{}, 0]]);
});

test('drops the backlog of the search index five minutes after the last report', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  measure.searchBacklog({ marks: 7, oldest_seconds: 2000 });
  now.mockReturnValue(1_000_000 + 5 * 60_000 - 1);
  expect(await pointsOf('dawwen.search.dirty_oldest')).toEqual([[{}, 2000]]);
  // A worker that no longer sweeps reports nothing, rather than an old value beside another worker's fresh one.
  now.mockReturnValue(1_000_000 + 5 * 60_000);
  expect(await pointsOf('dawwen.search.dirty_backlog')).toEqual([]);
  expect(await pointsOf('dawwen.search.dirty_oldest')).toEqual([]);
  now.mockRestore();
});
