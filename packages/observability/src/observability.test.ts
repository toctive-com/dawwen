// SPDX-License-Identifier: AGPL-3.0-only
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { findPrivateTexts, PRIVATE_TEXTS } from '@dawwen/testing';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  createLogger,
  type Fields,
  logCrashes,
  measure,
  nestLogger,
  safeError,
  safeFields,
  scrubText,
  startTelemetry,
  withJobSpan,
  withLogFields,
  withProviderSpan,
  withSpan,
  withTraceparent,
} from './index.js';

let exporter: InMemorySpanExporter;
let stop: () => Promise<void>;
afterEach(() => stop());

let output = '';
const lines = () =>
  output
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as object);
const log = createLogger({
  service: 'test',
  level: 'debug',
  destination: { write: (line: string) => void (output += line) },
});
beforeEach(() => {
  output = '';
  exporter = new InMemorySpanExporter();
  stop = startTelemetry({ service: 'test', environment: 'test', exporter });
});

const PRIVATE = Object.entries(PRIVATE_TEXTS);

test.each(PRIVATE)('no field can carry the %s text', (_name, text) => {
  const fields = { code: text, queue: text, title: text, transcript: text } as Fields;
  log.info('Saved', fields);
  withLogFields(fields, () => log.error('Failed', { error: new Error(text, { cause: text }) }));
  log.error('Failed', { error: Object.assign(new Error('x'), { code: text, name: text }) });
  nestLogger(log).error(new Error(text));
  nestLogger(log).error(text, undefined, 'ExceptionsHandler');
  const forged = `x\n    at Mona (${text} 10:30:15)\n    at ${text} 10:30:15`;
  log.error('Failed', { error: new Error(forged) });
  const changed = new Error(forged);
  changed.message = 'y';
  log.error('Failed', { error: changed });
  expect(findPrivateTexts(output)).toEqual([]);
  expect(lines()).toHaveLength(7);
});

test.each(PRIVATE)('no span can carry the %s text', async (_name, text) => {
  await expect(
    withSpan('work', { code: text, title: text } as Fields, (span) => {
      span.setAttribute('db.statement', text);
      span.addEvent(text);
      span.recordException(new Error(text));
      throw new Error(text);
    }),
  ).rejects.toThrow();
  const [span] = exporter.getFinishedSpans();
  expect(span?.status).toEqual({ code: 2 });
  const sent = JSON.stringify([span?.name, span?.attributes, span?.events, span?.status]);
  expect(findPrivateTexts(sent)).toEqual([]);
});

test('keeps ids, codes, routes and numbers', () => {
  const fields = {
    tenant_id: '01900000-0000-7000-8000-000000000001',
    route: '/v1/items/:id',
    model_id: 'google/gemini-2.5-flash:nitro',
    code: 'E_GOAL_LEVEL_ORDER',
    duration_ms: 12,
  };
  expect(safeFields({ ...fields, count: undefined })).toEqual(fields);
});

test('a phone number or a national id is not a number to log', () => {
  const fields = { count: 1012345678, duration_ms: 29001011234567, status: 200, attempt: NaN };
  expect(safeFields(fields)).toEqual({
    count: '[removed]',
    duration_ms: '[removed]',
    status: 200,
    attempt: '[removed]',
  });
});

test('a span name cannot carry a number, an email or Arabic text', async () => {
  const { arabic, phone, email } = PRIVATE_TEXTS;
  await withSpan(`GET /v1/${phone}/${email}/${arabic}`, {}, () => Promise.resolve());
  expect(findPrivateTexts(exporter.getFinishedSpans()[0]?.name ?? '')).toEqual([]);
});

test.each(PRIVATE)('a crash does not print the %s text', (_name, text) => {
  const codes: number[] = [];
  const target = Object.assign(new EventEmitter(), { exit: (code: number) => codes.push(code) });
  logCrashes(log, target);
  target.emit('uncaughtException', new RangeError(text, { cause: new Error(text) }));
  expect(lines()).toMatchObject([
    { level: 'error', msg: 'Crashed', error: { type: 'RangeError' } },
  ]);
  expect(codes).toEqual([1]);
  expect(findPrivateTexts(output)).toEqual([]);
});

test('masks personal data in the messages of libraries', () => {
  expect(scrubText('Mapped {/healthz, GET} route')).toBe('Mapped {/healthz, GET} route');
  expect(scrubText('Invalid "كلّم منى، بكرة" for user mona@example.com')).toBe(
    'Invalid "[text]" for user [email]',
  );
  expect(scrubText('call 0101 234 5678 or ٠١٠١٢٣٤٥٦٧٨')).toBe('call [number] or [number]');
  expect(scrubText('call 010 - 1234 - 5678')).toBe('call [number]');
  expect(scrubText('connect postgres://app:hunter2@db/x')).toBe(
    'connect postgres://[credentials]@db/x',
  );
  expect(scrubText('Authorization: Bearer abc.def')).toBe('Authorization: [token]');
  expect(scrubText('job 01900000-0000-7000-8000-000000000001 took 1200 ms')).toBe(
    'job 01900000-0000-7000-8000-000000000001 took 1200 ms',
  );
});

test('an error keeps its type, code, place and cause, but not its message', () => {
  const cause = Object.assign(new TypeError('secret'), { code: '23505', constraint: 'users_key' });
  const error = safeError(new Error('secret\n    at secret words', { cause }));
  expect(error).toMatchObject({
    type: 'Error',
    cause: { type: 'TypeError', code: '23505', constraint: 'users_key' },
  });
  expect(error.stack[0]).toMatch(/observability\.test\.ts:\d+:\d+/);
  expect(JSON.stringify(error)).not.toContain('secret');
  expect(safeError('secret')).toEqual({ type: 'string', stack: [] });
});

test('messages are fixed text', () => {
  const title = String('anything');
  // @ts-expect-error a variable can hold a user's words
  log.info(title);
  // @ts-expect-error so can a template
  log.info(`Saved ${title}`);
  log.info('Saved');
  expect(lines()).toHaveLength(3);
});

test('one trace runs from the request through the job to the provider', async () => {
  const data = await withSpan('POST /v1/captures', { request_id: 'request-1' }, () =>
    Promise.resolve(withTraceparent({ tenant_id: 't1', capture_id: 'c1' })),
  );
  const job = { id: 'j1', data: JSON.parse(JSON.stringify(data)) as unknown, retryCount: 1 };
  await withJobSpan('capture.process', job, async () => {
    log.info('Stage done');
    await withProviderSpan({ provider: 'fake', task_key: 'extract.items', attempt: 1 }, () =>
      Promise.resolve(),
    );
  });

  const [request, provider, worker] = exporter.getFinishedSpans();
  const trace_id = request?.spanContext().traceId;
  expect(trace_id).toMatch(/^[0-9a-f]{32}$/);
  expect(worker?.spanContext().traceId).toBe(trace_id);
  expect(provider?.spanContext().traceId).toBe(trace_id);
  expect(worker?.parentSpanContext?.spanId).toBe(request?.spanContext().spanId);
  expect(worker?.attributes).toEqual({
    queue: 'capture.process',
    job_id: 'j1',
    tenant_id: 't1',
    capture_id: 'c1',
    attempt: 2,
  });
  expect(lines()).toMatchObject([{ msg: 'Stage done', trace_id, job_id: 'j1' }]);
});

test('a job without a trace starts its own', async () => {
  await withJobSpan('demo', { id: 'j1', data: null }, () => Promise.resolve());
  expect(exporter.getFinishedSpans()[0]?.parentSpanContext).toBeUndefined();
  expect(withTraceparent({ a: 1 })).toEqual({ a: 1 });
});

test('sends the spans to the collector, with only the safe fields', async () => {
  const bodies: string[] = [];
  const collector = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      bodies.push(`${request.url} ${body}`);
      response.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((resolve) => collector.listen(0, '127.0.0.1', resolve));
  const { port } = collector.address() as AddressInfo;
  await stop();
  stop = startTelemetry({
    service: 'api',
    environment: 'staging',
    endpoint: `http://127.0.0.1:${port}`,
  });
  measure.syncRejection('E_NOT_FOUND');
  await withSpan('work', { queue: 'demo' }, (span) => {
    span.setAttribute('transcript', 'call Mona');
    return Promise.resolve();
  });
  await stop();
  await new Promise((resolve) => collector.close(resolve));
  expect(bodies.map((body) => body.split(' ')[0]).toSorted()).toEqual([
    '/v1/metrics',
    '/v1/traces',
  ]);
  expect(bodies.join()).toContain('"demo"');
  expect(bodies.join()).toContain('"E_NOT_FOUND"');
  for (const body of bodies) {
    expect(body).toContain('"staging"');
    expect(body).toContain('"service.instance.id"');
  }
  expect(bodies.join()).not.toContain('Mona');
});

test.each(['a.', 'a-', '%a', '1', '٣', 'sk-a', 'eyJa', '//'])(
  'a long message of "%s" does not block the process',
  (part) => {
    const start = performance.now();
    expect(scrubText(`${part.repeat(100_000)} a`).length).toBeLessThan(2_100);
    expect(performance.now() - start).toBeLessThan(500);
  },
);

test('a number at the cut of a long message does not stay in part', () => {
  expect(scrubText(`${'word '.repeat(399)}01012345678 and more`)).not.toContain('010');
});

test('a collector that is away does not delay or fail the shutdown', async () => {
  // Accepts connections and never answers.
  const collector = createServer(() => undefined);
  await new Promise<void>((resolve) => collector.listen(0, '127.0.0.1', resolve));
  const { port } = collector.address() as AddressInfo;
  await stop();
  const stopAlone = startTelemetry({
    service: 'api',
    environment: 'staging',
    endpoint: `http://127.0.0.1:${port}`,
  });
  stop = () => Promise.resolve();
  await withSpan('work', {}, () => Promise.resolve());
  const start = performance.now();
  await stopAlone();
  expect(performance.now() - start).toBeLessThan(3_000);
  collector.closeAllConnections();
  await new Promise((resolve) => collector.close(resolve));
}, 10_000);

test('[F5.6-AC8] a place never reaches a log or a span: its fields are not on the list (D-042)', () => {
  expect(
    safeFields({
      location_city: 'eg-aswan',
      location_lat: 24.09,
      location_lng: 32.9,
      latitude: 24.0889123,
      longitude: 32.8998456,
    }),
  ).toEqual({});
});
