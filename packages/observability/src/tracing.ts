// SPDX-License-Identifier: AGPL-3.0-only
import {
  type Attributes,
  context,
  propagation,
  ROOT_CONTEXT,
  type Span,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchSpanProcessor,
  type ReadableSpan,
  SimpleSpanProcessor,
  type SpanExporter,
  type SpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { type Fields, safeError, safeFields } from './fields.js';
import { withLogFields } from './logger.js';

export interface TracingOptions {
  service: string;
  environment: string;
  /** Base address of the collector. Without it, spans only connect the log lines of one request. */
  endpoint?: string | undefined;
  /** For tests. */
  exporter?: SpanExporter;
}

const SHUTDOWN_TIMEOUT_MS = 2_000;

const tracer = () => trace.getTracer('dawwen');

/** Call once, before the app starts. Returns the function that sends the remaining spans on shutdown. */
export function startTracing(options: TracingOptions): () => Promise<void> {
  const { service, environment, endpoint, exporter } = options;
  const processors: SpanProcessor[] = [];
  if (endpoint) {
    const url = new URL('v1/traces', endpoint.endsWith('/') ? endpoint : `${endpoint}/`).toString();
    // Drops spans when the collector is away; it never blocks a request.
    processors.push(
      new BatchSpanProcessor({ exporter: safeExporter(new OTLPTraceExporter({ url })) }),
    );
  }
  if (exporter) processors.push(new SimpleSpanProcessor({ exporter: safeExporter(exporter) }));
  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      'service.name': service,
      'deployment.environment.name': environment,
    }),
    spanProcessors: processors,
  });
  trace.setGlobalTracerProvider(provider);
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  return async () => {
    // The last spans are worth a short wait, but a collector that is away must not delay or fail the shutdown.
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
    });
    await Promise.race([provider.shutdown().catch(() => undefined), timeout]);
    clearTimeout(timer);
    trace.disable();
    context.disable();
    propagation.disable();
  };
}

/** The last check before spans leave the process: also libraries cannot add other attributes. */
function safeExporter(exporter: SpanExporter): SpanExporter {
  return {
    export: (spans, done) => exporter.export(spans.map(safeSpan), done),
    shutdown: () => exporter.shutdown(),
    ...(exporter.forceFlush
      ? { forceFlush: () => exporter.forceFlush?.() ?? Promise.resolve() }
      : {}),
  };
}

function safeSpan(span: ReadableSpan): ReadableSpan {
  return Object.create(span, {
    attributes: { value: safeFields(span.attributes), enumerable: true },
    events: { value: [], enumerable: true },
    status: { value: { code: span.status.code }, enumerable: true },
  }) as ReadableSpan;
}

/**
 * Runs `work` in a new span, with the fields also on its log lines. `name` is fixed text or a route pattern: put
 * ids in the fields.
 */
export function withSpan<T>(
  name: string,
  fields: Fields,
  work: (span: Span) => Promise<T>,
  { kind = SpanKind.INTERNAL, parent = context.active() } = {},
): Promise<T> {
  const span = tracer().startSpan(name, { kind, attributes: attributesOf(fields) }, parent);
  return context.with(trace.setSpan(parent, span), () =>
    withLogFields(fields, async () => {
      try {
        return await work(span);
      } catch (error) {
        failSpan(span, error);
        throw error;
      } finally {
        span.end();
      }
    }),
  );
}

export function failSpan(span: Span, error: unknown): void {
  span.setStatus({ code: SpanStatusCode.ERROR });
  const { code, type } = safeError(error);
  span.setAttributes(attributesOf({ code: code ?? type }));
}

export const attributesOf = (fields: Fields): Attributes => safeFields(fields);

/** The field of a job's data that continues the trace. */
export interface Traced {
  traceparent?: string;
}

/** Adds the current trace to the data of a job, so the worker continues it. */
export function withTraceparent<Data extends object>(data: Data): Data & Traced {
  const carrier: Traced = {};
  propagation.inject(context.active(), carrier);
  return { ...data, ...(carrier.traceparent ? { traceparent: carrier.traceparent } : {}) };
}

interface Job {
  id: string;
  data: unknown;
  retryCount?: number;
}

/** Runs a job in a span that continues the trace of the request that queued it. */
export function withJobSpan<T>(queue: string, job: Job, work: () => Promise<T>): Promise<T> {
  const data = (job.data ?? {}) as Traced & { tenant_id?: string; capture_id?: string };
  const fields: Fields = {
    queue,
    job_id: job.id,
    tenant_id: data.tenant_id,
    capture_id: data.capture_id,
    attempt: (job.retryCount ?? 0) + 1,
  };
  const { traceparent } = data;
  const parent = propagation.extract(ROOT_CONTEXT, traceparent ? { traceparent } : {});
  return withSpan(`job ${queue}`, fields, work, { kind: SpanKind.CONSUMER, parent });
}

/** Runs a call to an AI, speech or calendar provider in a span. */
export function withProviderSpan<T>(
  fields: Fields & { provider: string },
  work: (span: Span) => Promise<T>,
): Promise<T> {
  return withSpan(`call ${fields.provider}`, fields, work, { kind: SpanKind.CLIENT });
}
