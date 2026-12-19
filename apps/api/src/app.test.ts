// SPDX-License-Identifier: AGPL-3.0-only
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';
import { createOpenApiDocument } from './openapi.js';

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createApp({ logger: false });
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
