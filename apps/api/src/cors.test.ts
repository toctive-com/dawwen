// SPDX-License-Identifier: AGPL-3.0-only
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';

// The web origin of `createApp()` without settings, as in development.
const WEB = 'http://localhost:8081';
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(() => app.close());

const preflight = (origin: string) =>
  app.inject({
    method: 'OPTIONS',
    url: '/v1/auth/refresh',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,x-dawwen-client',
    },
  });

test('the web app may call with its cookie', async () => {
  const response = await preflight(WEB);
  expect(response.headers['access-control-allow-origin']).toBe(WEB);
  expect(response.headers['access-control-allow-credentials']).toBe('true');
  expect(String(response.headers['access-control-allow-headers'])).toContain('X-Dawwen-Client');
  expect(response.headers['access-control-max-age']).toBe('600');
});

test.each(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'])(
  'the desktop app %s may call, but never with cookies',
  async (origin) => {
    const response = await preflight(origin);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers).not.toHaveProperty('access-control-allow-credentials');
  },
);

test.each(['https://evil.example.com', 'null', 'http://localhost:8082'])(
  'a foreign origin %s gets no CORS header',
  async (origin) => {
    const response = await preflight(origin);
    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
    expect(response.headers).not.toHaveProperty('access-control-allow-credentials');
  },
);

test('an answer to the web app shows its request id and limits', async () => {
  const response = await app.inject({ method: 'GET', url: '/healthz', headers: { origin: WEB } });
  expect(response.headers['access-control-allow-origin']).toBe(WEB);
  expect(String(response.headers['access-control-expose-headers'])).toContain('Retry-After');
});
