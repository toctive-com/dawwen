// SPDX-License-Identifier: AGPL-3.0-only
import type { Attributes, Counter, Histogram, Meter, ObservableGauge } from '@opentelemetry/api';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import type { Resource } from '@opentelemetry/resources';
import {
  AggregationTemporality,
  createAllowListAttributesProcessor,
  type IMetricReader,
  InstrumentType,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { type Field, safeFields } from './fields.js';

/**
 * The only labels. Every combination of values is stored apart, so a label has few values: ids of tenants, captures
 * or devices belong in logs and spans.
 */
const LABELS = [
  'method',
  'route',
  'status',
  'queue',
  'table',
  'stage',
  'outcome',
  'provider',
  'model_id',
  'task_key',
  'code',
  'scope',
] as const;
type Label = (typeof LABELS)[number];
type Labels = { [Name in Label]?: string | number | undefined };

const INTERVAL_MS = 30_000;
const REQUEST_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
/** Dense around the targets for a note of 60 seconds: 10 s for half of them and 25 s for 95 % (06-quality §6). */
const WORK_BUCKETS = [
  0.1, 0.25, 0.5, 1, 2, 3, 5, 7.5, 10, 12.5, 15, 20, 25, 30, 45, 60, 120, 300, 900,
];
const COUNT_BUCKETS = [0, 1, 2, 5, 10, 25, 50, 100, 500];
const AGE_BUCKETS = [0, 60, 300, 900, 3600, 21_600, 86_400, 259_200, 604_800];

export type Outcome = 'done' | 'failed';

/** One queue at this moment. */
export interface QueueState {
  name: string;
  /** Jobs that could run now. */
  ready: number;
  active: number;
  /** How long the oldest of the ready jobs waits. */
  oldest_seconds: number;
}

interface Instruments {
  meter: Meter;
  requests: Histogram;
  jobs: Histogram;
  stages: Histogram;
  captures: Histogram;
  aiCalls: Histogram;
  hedges: Counter;
  speech: Counter;
  rejections: Counter;
  probeUses: Counter;
  windowFlips: Counter;
  entityArgs: Counter;
  defaultModelsMissing: ObservableGauge;
  budgetSpent: ObservableGauge;
  costDrift: ObservableGauge;
  searchBacklog: ObservableGauge;
  searchOldest: ObservableGauge;
  uploads: Histogram;
  uploadAge: Histogram;
  ready: ObservableGauge;
  active: ObservableGauge;
  oldest: ObservableGauge;
}

/** Undefined until the service starts its telemetry, so tests and scripts measure nothing. */
let instruments: Instruments | undefined;

/** A gauge that was not read this time has no value; the SDK would repeat the old one for ever. */
export const temporalityOf = (type: InstrumentType) =>
  type === InstrumentType.OBSERVABLE_GAUGE
    ? AggregationTemporality.DELTA
    : AggregationTemporality.CUMULATIVE;

class Exporter extends OTLPMetricExporter {
  override selectAggregationTemporality = temporalityOf;
}

export interface MetricsOptions {
  resource: Resource;
  endpoint?: string | undefined;
  reader?: IMetricReader | undefined;
}

export function startMetrics({ resource, endpoint, reader }: MetricsOptions): () => Promise<void> {
  const readers: IMetricReader[] = reader ? [reader] : [];
  if (endpoint) {
    readers.push(
      new PeriodicExportingMetricReader({
        exporter: new Exporter({ url: endpoint }),
        exportIntervalMillis: INTERVAL_MS,
        exportTimeoutMillis: INTERVAL_MS / 3,
      }),
    );
  }
  if (readers.length === 0) return () => Promise.resolve();
  const provider = new MeterProvider({
    resource,
    readers,
    views: [
      {
        instrumentName: '*',
        attributesProcessors: [createAllowListAttributesProcessor([...LABELS])],
      },
    ],
  });
  // Not the global provider: then libraries would add metrics of their own.
  const meter = provider.getMeter('dawwen');
  const histogram = (name: string, unit: string, description: string, buckets: number[]) =>
    meter.createHistogram(name, {
      unit,
      description,
      advice: { explicitBucketBoundaries: buckets },
    });
  const gauge = (name: string, unit: string, description: string) =>
    meter.createObservableGauge(name, { unit, description });
  const own: Instruments = {
    meter,
    requests: histogram('http.server.request.duration', 's', 'HTTP requests', REQUEST_BUCKETS),
    jobs: histogram('dawwen.job.duration', 's', 'One attempt of a job', WORK_BUCKETS),
    stages: histogram('dawwen.stage.duration', 's', 'One pipeline stage', WORK_BUCKETS),
    captures: histogram(
      'dawwen.capture.duration',
      's',
      'From the stored recording to its filed items',
      WORK_BUCKETS,
    ),
    aiCalls: histogram(
      'dawwen.ai.call.duration',
      's',
      'One request to a model, by task and model (03-ai §8.6)',
      WORK_BUCKETS,
    ),
    hedges: meter.createCounter('dawwen.ai.hedges', {
      unit: '{request}',
      description:
        'Second requests to a slow model (03-ai §2.1 rule 3): sent, won, or capped by the daily share',
    }),
    speech: meter.createCounter('dawwen.speech.audio', {
      unit: 's',
      description: 'Audio sent to speech recognition',
    }),
    rejections: meter.createCounter('dawwen.sync.rejections', {
      description: 'Uploaded commands that the server refused',
    }),
    probeUses: meter.createCounter('dawwen.auth.probe_uses', {
      unit: '{request}',
      description:
        'Requests with the probe credential (06-quality §2.7.1): uses are counted, not logged',
    }),
    windowFlips: meter.createCounter('dawwen.sync.window_flips', {
      unit: '{row}',
      description: 'Rows that entered or left the window of the devices by their age',
    }),
    entityArgs: meter.createCounter('dawwen.agent.entity_args', {
      unit: '{call}',
      description:
        'Agent tool calls that name entities, by how their handles fared (E3 F3.2 Behavior 3a): resolved, malformed_id, hallucinated_ref',
    }),
    defaultModelsMissing: gauge(
      'dawwen.ai.default_models_missing',
      '{model}',
      'Models of a default chain that the last catalog check found gone or unfit: 1, and 0 once back (03-ai §1.6)',
    ),
    budgetSpent: gauge(
      'dawwen.budget.spent_ratio',
      '1',
      'Spend of this month ÷ its cap, the highest over the tenants of a scope (03-ai §8.2; 1 = the cap)',
    ),
    costDrift: gauge(
      'dawwen.ai.cost_drift_ratio',
      '1',
      'The largest daily drift of recorded AI cost from what OpenRouter charged the key, over the days compared (F0.8-AC3)',
    ),
    searchBacklog: gauge(
      'dawwen.search.dirty_backlog',
      '{mark}',
      'Marks of search_dirty over all tenants after the last sweep: items whose search index is behind (02 §2.1)',
    ),
    searchOldest: gauge(
      'dawwen.search.dirty_oldest',
      's',
      'Age of the oldest mark of search_dirty after the last sweep; 0 without marks',
    ),
    uploads: histogram(
      'dawwen.client.upload_queue',
      '{recording}',
      'Recordings that wait on a device, at each report',
      COUNT_BUCKETS,
    ),
    uploadAge: histogram(
      'dawwen.client.upload_oldest',
      's',
      'Age of the oldest waiting recording, at each report',
      AGE_BUCKETS,
    ),
    ready: gauge('dawwen.queue.ready', '{job}', 'Jobs that could run now'),
    active: gauge('dawwen.queue.active', '{job}', 'Jobs that run now'),
    oldest: gauge('dawwen.queue.oldest', 's', 'How long the oldest ready job waits'),
  };
  own.defaultModelsMissing.addCallback((result) => {
    for (const { model_id, code, value } of missingDefaults.values()) {
      result.observe(value, labels({ model_id, code }));
    }
  });
  own.budgetSpent.addCallback((result) => {
    for (const [scope, ratio] of budgetRatios) result.observe(ratio, labels({ scope }));
  });
  own.costDrift.addCallback((result) => {
    for (const [scope, ratio] of driftRatios) result.observe(ratio, labels({ scope }));
  });
  own.searchBacklog.addCallback((result) => {
    const state = freshSearchState();
    if (state) result.observe(state.marks);
  });
  own.searchOldest.addCallback((result) => {
    const state = freshSearchState();
    if (state) result.observe(state.oldest_seconds);
  });
  instruments = own;
  return async () => {
    if (instruments === own) instruments = undefined;
    await provider.shutdown();
  };
}

const labels = (values: Labels): Attributes => {
  const { outcome, ...fields } = values;
  return {
    ...safeFields(fields satisfies { [Name in Field]?: unknown }),
    ...(outcome && { outcome }),
  };
};

/**
 * The result of the last check of the default chains, by model and reason. A model that was missing and is back stays
 * with 0, so its alert resolves instead of waiting for the series to go stale.
 */
const missingDefaults = new Map<string, { model_id: string; code: string; value: 0 | 1 }>();

/** The spend ratio of each scope at the last reconciliation, kept until the next one. */
const budgetRatios = new Map<string, number>();

/** The worst drift of each scope at the last comparison with OpenRouter, kept until the next one. */
const driftRatios = new Map<string, number>();

/**
 * The backlog of the search index at the last report of this process. No tenant: a label has few values. Any worker
 * may run the sweep, so a value is reported for `SEARCH_STATE_MS` only: a worker that stopped sweeping, or a run that
 * hangs, never keeps an old value alive beside the fresh one of another worker.
 */
let searchState: { marks: number; oldest_seconds: number; at: number } | undefined;
export const SEARCH_STATE_MS = 5 * 60_000;
const freshSearchState = () =>
  searchState && Date.now() - searchState.at < SEARCH_STATE_MS ? searchState : undefined;

/** Numbers can come from a device. One wrong number would spoil a sum for good. */
const add = (value: number, max: number, write: (value: number) => void) => {
  if (Number.isFinite(value) && value >= 0) write(Math.min(value, max));
};
const DAY = 86_400;

/** One function for each thing that happens. They never throw, and do nothing without a collector. */
export const measure = {
  request: ({
    seconds,
    ...rest
  }: {
    method: string;
    route: string;
    status: number;
    seconds: number;
  }) => add(seconds, DAY, (value) => instruments?.requests.record(value, labels(rest))),
  job: ({ seconds, ...rest }: { queue: string; outcome: Outcome; seconds: number }) =>
    add(seconds, DAY, (value) => instruments?.jobs.record(value, labels(rest))),
  stage: ({ seconds, ...rest }: { stage: string; outcome: Outcome; seconds: number }) =>
    add(seconds, DAY, (value) => instruments?.stages.record(value, labels(rest))),
  /** The whole way of one recording, which the target of F0.8 is about. */
  capture: ({ seconds, outcome }: { outcome: Outcome; seconds: number }) =>
    add(seconds, 30 * DAY, (value) => instruments?.captures.record(value, labels({ outcome }))),
  /** One request to a model; a request that the caller or a faster one stopped is not measured. */
  aiCall: ({
    seconds,
    ...rest
  }: {
    task_key: string;
    model_id: string;
    outcome: Outcome;
    seconds: number;
  }) => add(seconds, DAY, (value) => instruments?.aiCalls.record(value, labels(rest))),
  /** `sent`: a second request went out; `won`: it answered first; `capped`: the share of the day was reached. */
  aiHedge: (values: { task_key: string; code: 'sent' | 'won' | 'capped' }) =>
    instruments?.hedges.add(1, labels(values)),
  speech: ({ seconds, ...rest }: { provider: string; model_id: string; seconds: number }) =>
    add(seconds, DAY, (value) => instruments?.speech.add(value, labels(rest))),
  syncRejection: (code: string) => instruments?.rejections.add(1, labels({ code })),
  /** A request with the probe credential, by route; `failed` when it was refused. */
  probeUse: ({ route, outcome }: { route: string; outcome: Outcome }) =>
    instruments?.probeUses.add(1, labels({ route, outcome })),
  windowFlips: ({ rows, table }: { table: string; rows: number }) =>
    instruments?.windowFlips.add(rows, labels({ table })),
  /**
   * One agent tool call with entity arguments (E3 F3.2 Behavior 3a): `resolved`, or why it was refused. The
   * malformed-id failure rate is the refused ones ÷ all of them.
   */
  agentEntityArgs: (code: 'resolved' | 'malformed_id' | 'hallucinated_ref') =>
    instruments?.entityArgs.add(1, labels({ code })),
  /** After each check of the catalog: every default model that is gone now (`code`: why, as `whyNot` says). */
  defaultModelsMissing: (missing: readonly { model_id: string; code: string }[]) => {
    for (const entry of missingDefaults.values()) entry.value = 0;
    for (const { model_id, code } of missing) {
      missingDefaults.set(`${model_id} ${code}`, { model_id, code, value: 1 });
    }
  },
  /** After each reconciliation of the budgets: the highest spend ÷ cap per scope (`AiBudget*` alerts read it). */
  budgetSpent: (ratios: readonly { scope: string; ratio: number }[]) => {
    for (const { scope, ratio } of ratios) {
      if (Number.isFinite(ratio) && ratio >= 0) budgetRatios.set(scope, ratio);
    }
  },
  /**
   * After each comparison with OpenRouter's activity: the largest drift ratio per scope over the days compared, 0 when
   * every day is within rounding (`AiCostDrift` reads it).
   */
  costDrift: (ratios: readonly { scope: string; ratio: number }[]) => {
    for (const { scope, ratio } of ratios) {
      if (Number.isFinite(ratio) && ratio >= 0) driftRatios.set(scope, ratio);
    }
  },
  /**
   * At the start and the end of each sweep of the search index: the marks over all tenants and the age of the oldest.
   * Reported for five minutes.
   */
  searchBacklog: ({ marks, oldest_seconds }: { marks: number; oldest_seconds: number }) => {
    if ([marks, oldest_seconds].every((value) => Number.isFinite(value) && value >= 0)) {
      searchState = { marks, oldest_seconds, at: Date.now() };
    }
  },
  /** What a device says about its recordings that are not uploaded yet (F1.2). */
  uploadQueue: ({ waiting, oldest_seconds }: { waiting: number; oldest_seconds: number }) => {
    add(waiting, 10_000, (value) => instruments?.uploads.record(value));
    add(oldest_seconds, 365 * DAY, (value) => instruments?.uploadAge.record(value));
  },
};

/** Reads the queues each time the metrics are sent. Returns the function that stops it. */
export function observeQueues(
  read: () => Promise<QueueState[]>,
  onError: (error: unknown) => void,
): () => void {
  if (!instruments) return () => undefined;
  const { meter, ready, active, oldest } = instruments;
  const gauges = [ready, active, oldest];
  let reading = false;
  const observe: Parameters<Meter['addBatchObservableCallback']>[0] = async (result) => {
    // Each read holds a connection that the jobs need too, so a slow database gets only one.
    if (reading) {
      onError(new Error('The last read has not finished'));
      return;
    }
    reading = true;
    try {
      for (const queue of await read()) {
        const of = labels({ queue: queue.name });
        result.observe(ready, queue.ready, of);
        result.observe(active, queue.active, of);
        result.observe(oldest, queue.oldest_seconds, of);
      }
    } catch (error) {
      onError(error);
    } finally {
      reading = false;
    }
  };
  meter.addBatchObservableCallback(observe, gauges);
  return () => meter.removeBatchObservableCallback(observe, gauges);
}
