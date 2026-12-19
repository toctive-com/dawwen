// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from 'node:crypto';
import {
  context,
  ROOT_CONTEXT,
  type Span,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { withLogFields, type Logger } from './logger.js';
import { attributesOf } from './tracing.js';

/** The parts of Fastify that are used here, so this package does not depend on it. */
interface Request {
  method: string;
  headers: Record<string, unknown>;
  routeOptions: { url?: string | undefined };
}
interface Reply {
  statusCode: number;
  elapsedTime: number;
  header: (name: string, value: string) => unknown;
}
interface Server {
  addHook: ((
    name: 'onRequest',
    hook: (request: Request, reply: Reply, done: () => void) => void,
  ) => unknown) &
    ((
      name: 'onResponse',
      hook: (request: Request, reply: Reply, done: () => void) => void,
    ) => unknown);
}

const REQUEST_ID = /^[\w-]{8,64}$/;

/**
 * One span and one log line for each request, and an id that the client can show in an error message. A client's
 * own `x-request-id` is kept, so a report from a device can be found.
 */
export function observeRequests(server: Server, log: Logger): void {
  const spans = new WeakMap<Request, Span>();

  server.addHook('onRequest', (request, reply, done) => {
    const sent = request.headers['x-request-id'];
    const request_id = typeof sent === 'string' && REQUEST_ID.test(sent) ? sent : randomUUID();
    reply.header('x-request-id', request_id);
    // The route is the pattern; unknown addresses have none, and can contain anything.
    const fields = {
      request_id,
      method: request.method,
      route: request.routeOptions.url ?? 'unknown',
    };
    // A new trace: callers outside our servers do not choose what is sampled.
    const span = trace
      .getTracer('dawwen')
      .startSpan(
        `${fields.method} ${fields.route}`,
        { kind: SpanKind.SERVER, attributes: attributesOf(fields) },
        ROOT_CONTEXT,
      );
    spans.set(request, span);
    context.with(trace.setSpan(ROOT_CONTEXT, span), () => withLogFields(fields, done));
  });

  server.addHook('onResponse', (request, reply, done) => {
    const status = reply.statusCode;
    const fields = { status, duration_ms: Math.round(reply.elapsedTime) };
    const span = spans.get(request);
    span?.setAttributes(attributesOf(fields));
    if (status >= 500) span?.setStatus({ code: SpanStatusCode.ERROR });
    if (status >= 500) log.error('Request failed', fields);
    // Uptime checks call this every few seconds.
    else if (request.routeOptions.url === '/healthz') log.debug('Request done', fields);
    else log.info('Request done', fields);
    span?.end();
    done();
  });
}
