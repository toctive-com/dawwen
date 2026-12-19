// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from 'node:crypto';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type { IMetricReader } from '@opentelemetry/sdk-metrics';
import type { SpanExporter } from '@opentelemetry/sdk-trace';
import { startMetrics } from './metrics.js';
import { startTracing } from './tracing.js';

export interface TelemetryOptions {
  service: string;
  environment: string;
  /** Base address of the collector. Without it, spans only connect the log lines of one request. */
  endpoint?: string | undefined;
  /** For tests. */
  exporter?: SpanExporter;
  reader?: IMetricReader;
}

const SHUTDOWN_TIMEOUT_MS = 2_000;

/** Call once, before the app starts. Returns the function that sends what is left on shutdown. */
export function startTelemetry(options: TelemetryOptions): () => Promise<void> {
  const { service, environment, endpoint, exporter, reader } = options;
  const resource = resourceFromAttributes({
    'service.name': service,
    // Two processes of one service count apart; without it, each would overwrite the numbers of the other.
    'service.instance.id': randomUUID(),
    'deployment.environment.name': environment,
  });
  const addressOf = (signal: string) =>
    endpoint && new URL(`v1/${signal}`, endpoint.endsWith('/') ? endpoint : `${endpoint}/`).href;
  const stopTracing = startTracing({ resource, endpoint: addressOf('traces'), exporter });
  const stopMetrics = startMetrics({ resource, endpoint: addressOf('metrics'), reader });
  return async () => {
    // Worth a short wait, but a collector that is away must not delay or fail the shutdown.
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
    });
    await Promise.race([Promise.allSettled([stopTracing(), stopMetrics()]), timeout]);
    clearTimeout(timer);
  };
}
