// SPDX-License-Identifier: AGPL-3.0-only
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { setTimeout } from 'node:timers/promises';
import {
  createLogger,
  type Logger,
  nestLogger,
  observeRequests,
  startTelemetry,
} from '@dawwen/observability';
import { Controller, Get, Post, VERSION_NEUTRAL } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AggregationTemporality,
  type DataPoint,
  type Histogram,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createOpenApiDocument } from './openapi.js';

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createApp();
  await app.init();
});

afterAll(() => app.close());

test('GET /healthz answers without the version prefix', async () => {
  const response = await app.inject({ method: 'GET', url: '/healthz' });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
  expect((await app.inject({ method: 'GET', url: '/v1/healthz' })).statusCode).toBe(404);
});

test('GET /.well-known/jwks.json serves the public keys without the version prefix', async () => {
  const response = await app.inject({ method: 'GET', url: '/.well-known/jwks.json' });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('public, max-age=300');
  const { keys } = response.json<{ keys: Record<string, string>[] }>();
  expect(keys).toHaveLength(1);
  expect(keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
  expect(keys[0]).not.toHaveProperty('d');
});

test('the OpenAPI 3.1 document is generated from the zod DTOs', () => {
  const document = createOpenApiDocument(app);
  expect(document.openapi).toBe('3.1.0');
  expect(document.paths['/healthz']?.get?.operationId).toBe('getHealth');
  expect(document.paths['/healthz']?.get?.responses['200']).toMatchObject({
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Health_Output' } } },
  });
  expect(document.components?.schemas?.['Health_Output']).toMatchObject({
    type: 'object',
    properties: { status: { const: 'ok' } },
    required: ['status'],
  });
  expect(document.paths['/healthz']?.get?.responses['default']).toMatchObject({
    content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
  });
  expect(document.components?.schemas?.['Problem']).toMatchObject({
    required: ['type', 'title', 'status', 'code'],
  });
});

test('each request has one log line and an id, without its address', async () => {
  let output = '';
  const write = (line: string) => void (output += line);
  const observed = await createApp({
    log: createLogger({ service: 'api', level: 'info', destination: { write } }),
  });
  await observed.init();
  output = '';

  const sent = { 'x-request-id': 'device-request-1' };
  const known = await observed.inject({ method: 'GET', url: '/healthz', headers: sent });
  expect(known.headers['x-request-id']).toBe('device-request-1');
  expect(output).toBe('');

  const unknown = await observed.inject({
    method: 'GET',
    url: '/v1/no-such-route?q=mona',
    headers: { 'x-request-id': 'two words' },
  });
  const request_id = unknown.headers['x-request-id'];
  expect(request_id).toMatch(/^[\da-f-]{36}$/);
  const lines = output.trim().split('\n');
  expect(lines).toHaveLength(1);
  expect(unknown.json()).toMatchObject({ code: 'E_NOT_FOUND', request_id });
  expect(JSON.parse(lines[0] ?? '')).toMatchObject({
    msg: 'Request done',
    request_id,
    method: 'GET',
    status: 404,
  });
  expect(output).not.toContain('mona');
  await observed.close();
});

test('an address that cannot be decoded is refused in our format, without repeating it', async () => {
  const response = await app.inject({ method: 'GET', url: '/v1/mona%E0%A4%A' });
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(response.json()).toEqual({
    type: 'about:blank',
    title: 'Bad Request',
    status: 400,
    code: 'E_INVALID_REQUEST',
  });
});

@Controller({ path: 'probe', version: VERSION_NEUTRAL })
class ProbeController {
  static readonly log = { current: undefined as Logger | undefined };

  @Post('echo')
  async echo() {
    await setTimeout(20);
    ProbeController.log.current?.info('Working');
    return {};
  }

  @Get('slow')
  async slow() {
    await setTimeout(300);
    return {};
  }

  @Get('throws')
  throws() {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- a library can do this
    throw 'call Mona';
  }
}

test('over real connections: own ids, clients that leave, and thrown text', async () => {
  let output = '';
  const write = (line: string) => void (output += line);
  const log = createLogger({ service: 'api', level: 'info', destination: { write } });
  ProbeController.log.current = log;
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
  const stopTelemetry = startTelemetry({ service: 'api', environment: 'development', reader });
  const module = await Test.createTestingModule({ controllers: [ProbeController] }).compile();
  const server = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: nestLogger(log),
  });
  observeRequests(server.getHttpAdapter().getInstance(), log);
  await server.listen(0, '127.0.0.1');
  const url = await server.getUrl();
  output = '';

  const ids = ['request-a', 'request-b', 'request-c'];
  await Promise.all(
    ids.map((id) =>
      fetch(`${url}/probe/echo`, {
        method: 'POST',
        headers: { 'x-request-id': id, 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'x'.repeat(100_000) }),
      }),
    ),
  );
  await expect(fetch(`${url}/probe/slow`, { signal: AbortSignal.timeout(100) })).rejects.toThrow();
  expect((await fetch(`${url}/probe/throws`)).status).toBe(500);
  await server.close();

  const lines = output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  const working = lines.filter(({ msg }) => msg === 'Working').map((line) => line['request_id']);
  expect(working.toSorted()).toEqual(ids);
  expect(lines).toContainEqual(
    expect.objectContaining({ msg: 'Request done', route: '/probe/slow', status: 499 }),
  );
  expect(lines).toContainEqual(
    expect.objectContaining({ msg: 'Request failed', route: '/probe/throws', status: 500 }),
  );
  expect(output).not.toContain('Mona');

  await reader.forceFlush();
  const measured = exporter
    .getMetrics()
    .flatMap(({ scopeMetrics }) => scopeMetrics.flatMap(({ metrics }) => metrics))
    .filter(({ descriptor }) => descriptor.name === 'http.server.request.duration')
    .flatMap(({ dataPoints }) => dataPoints as DataPoint<Histogram>[])
    .map(({ attributes, value }) => [attributes, value.count]);
  expect(measured).toHaveLength(3);
  expect(measured).toContainEqual([{ method: 'POST', route: '/probe/echo', status: 201 }, 3]);
  expect(measured).toContainEqual([{ method: 'GET', route: '/probe/slow', status: 499 }, 1]);
  expect(measured).toContainEqual([{ method: 'GET', route: '/probe/throws', status: 500 }, 1]);
  await stopTelemetry();
});
