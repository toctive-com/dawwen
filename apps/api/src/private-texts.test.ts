// SPDX-License-Identifier: AGPL-3.0-only
// What a person wrote can arrive in every part of a request. None of it may reach the logs or the traces.
import { createLogger, startTelemetry } from '@dawwen/observability';
import { findPrivateTexts, PRIVATE_TEXTS } from '@dawwen/testing';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from './app.js';

const ALL = JSON.stringify(PRIVATE_TEXTS);
const exporter = new InMemorySpanExporter();
let app: NestFastifyApplication;
let output = '';
let stopTelemetry: () => Promise<void>;

beforeAll(async () => {
  stopTelemetry = startTelemetry({ service: 'api', environment: 'development', exporter });
  const write = (line: string) => void (output += line);
  app = await createApp({
    log: createLogger({ service: 'api', level: 'debug', destination: { write } }),
  });
  const server = app.getHttpAdapter().getInstance();
  server.post('/echo/:text', (request) => request.body);
  server.post('/fails/:text', (request) => {
    throw new Error(ALL, { cause: { body: request.body } });
  });
  await app.listen(0, '127.0.0.1');
});

afterAll(async () => {
  await app.close();
  await stopTelemetry();
});

test.each(Object.entries(PRIVATE_TEXTS))('a request with the %s text', async (_name, text) => {
  output = '';
  exporter.reset();
  const encoded = encodeURIComponent(text);
  const url = await app.getUrl();
  const json = { 'content-type': 'application/json' };
  const headers = {
    'user-agent': encoded,
    referer: `https://example.com/?q=${encoded}`,
    cookie: `note=${encoded}`,
    'x-request-id': encoded,
    traceparent: encoded,
  };
  const post = (path: string, body: string, type: object = json) =>
    fetch(url + path, { method: 'POST', headers: { ...headers, ...type }, body });
  const statuses = [
    await fetch(`${url}/v1/${encoded}?q=${encoded}`, { headers }),
    await fetch(`${url}/${encoded}%E0%A4%A`, { headers }),
    await post(`/echo/${encoded}?q=${encoded}`, JSON.stringify({ [text]: text })),
    await post(`/echo/${encoded}`, `{"note": ${text}`),
    await post(`/echo/${encoded}`, text, { 'content-type': 'text/xml' }),
    await post(`/fails/${encoded}`, JSON.stringify({ text })),
  ].map(({ status }) => status);
  expect(statuses).toEqual([404, 400, 200, 400, 415, 500]);

  // Not one line for the address that cannot be decoded: Fastify refuses it before our code runs.
  await expect.poll(() => exporter.getFinishedSpans().length).toBe(5);
  expect(output.trim().split('\n').length).toBeGreaterThanOrEqual(5);
  expect(output).toContain('"route":"/fails/:text"');
  const spans = exporter
    .getFinishedSpans()
    .map(({ name, attributes, events, status }) => ({ name, attributes, events, status }));
  expect(findPrivateTexts(output + JSON.stringify(spans))).toEqual([]);
});
