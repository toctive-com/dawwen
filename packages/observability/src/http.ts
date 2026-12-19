// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from 'node:crypto';
import { context, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { withLogFields, type Logger } from './logger.js';
import { measure } from './metrics.js';
import { attributesOf } from './tracing.js';

/** The parts of Fastify that are used here, so this package does not depend on it. */
interface Request {
  method: string;
  headers: Record<string, unknown>;
  routeOptions: { url?: string | undefined };
}
interface Reply {
  raw: {
    statusCode: number;
    writableEnded: boolean;
    once: (event: 'close', listener: () => void) => unknown;
  };
  elapsedTime: number;
  header: (name: string, value: string) => unknown;
}
interface Server {
  addHook: (
    name: 'onRequest',
    hook: (request: Request, reply: Reply, done: () => void) => void,
  ) => unknown;
}

/** The usual status in logs for a client that went away before the answer. */
const CLIENT_LEFT = 499;
const REQUEST_ID = /^[\w-]{8,64}$/;

/**
 * One span and one log line for each request, and an id that the client can show in an error message. A client's
 * own `x-request-id` is kept, so a report from a device can be found.
 */
export function observeRequests(server: Server, log: Logger): void {
  server.addHook('onRequest', (request, reply, done) => {
    const sent = request.headers['x-request-id'];
    const request_id = typeof sent === 'string' && REQUEST_ID.test(sent) ? sent : randomUUID();
    reply.header('x-request-id', request_id);
    // The route is the pattern; unknown addresses have none, and can contain anything.
    const route = request.routeOptions.url ?? 'unknown';
    const fields = { request_id, method: request.method, route };
    // A new trace: callers outside our servers do not choose what is sampled.
    const span = trace
      .getTracer('dawwen')
      .startSpan(
        `${request.method} ${route}`,
        { kind: SpanKind.SERVER, attributes: attributesOf(fields) },
        ROOT_CONTEXT,
      );
    const inRequest = (work: () => void) =>
      context.with(trace.setSpan(ROOT_CONTEXT, span), () => withLogFields(fields, work));

    // Not Fastify's `onResponse`: that does not run when the client goes away.
    reply.raw.once('close', () => {
      const status = reply.raw.writableEnded ? reply.raw.statusCode : CLIENT_LEFT;
      const result = { status, duration_ms: Math.round(reply.elapsedTime) };
      span.setAttributes(attributesOf(result));
      measure.request({ method: request.method, route, status, seconds: reply.elapsedTime / 1000 });
      if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      inRequest(() => {
        if (status >= 500) log.error('Request failed', result);
        // Uptime checks call this every few seconds.
        else if (route === '/healthz') log.debug('Request done', result);
        else log.info('Request done', result);
      });
      span.end();
    });
    inRequest(done);
  });
}
