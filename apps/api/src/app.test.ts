// SPDX-License-Identifier: AGPL-3.0-only
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createLogger } from '@dawwen/observability';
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
});

test('each request has one log line and an id, without its address', async () => {
  let output = '';
  const write = (line: string) => void (output += line);
  const observed = await createApp(
    createLogger({ service: 'api', level: 'info', destination: { write } }),
  );
  await observed.init();
  output = '';

  const sent = { 'x-request-id': 'device-request-1' };
  const known = await observed.inject({ method: 'GET', url: '/healthz', headers: sent });
  expect(known.headers['x-request-id']).toBe('device-request-1');
  expect(output).toBe('');

  const unknown = await observed.inject({
    method: 'GET',
    url: '/v1/search?q=mona',
    headers: { 'x-request-id': 'two words' },
  });
  const request_id = unknown.headers['x-request-id'];
  expect(request_id).toMatch(/^[\da-f-]{36}$/);
  const lines = output.trim().split('\n');
  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0] ?? '')).toMatchObject({
    msg: 'Request done',
    request_id,
    method: 'GET',
    status: 404,
  });
  expect(output).not.toContain('mona');
  await observed.close();
});
