// SPDX-License-Identifier: AGPL-3.0-only
import { setTimeout } from 'node:timers/promises';
import { CommandError, ERROR_CODES, type ErrorCode, problemSchema } from '@dawwen/core';
import { createLogger, observeRequests } from '@dawwen/observability';
import { Body, Controller, Get, Module, Param, Post, Res } from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { createZodDto, ZodResponse, ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { ApiError } from './api-error.js';
import { ProblemFilter } from './problem.filter.js';

class NoteDto extends createZodDto(
  z.strictObject({
    title: z.string().min(1),
    tags: z.array(z.string()).default([]),
    counts: z.record(z.string(), z.number()).optional(),
  }),
) {}

const THROWN = new Map<string, unknown>(
  Object.entries({
    limited: new ApiError('E_RATE_LIMITED', { retryAfterSeconds: 29.2 }),
    command: new CommandError('E_INVALID_ARGS', ['patch.locale']),
    bug: new Error('Could not save «كلّم منى»'),
    text: 'call Mona',
    nothing: undefined,
    // Another library's error is not an answer to our client.
    foreign: Object.assign(new Error('Upstream said no'), { statusCode: 404 }),
  }),
);

@Controller('probe')
class ProbeController {
  @Post()
  create(@Body() note: NoteDto) {
    return note;
  }

  @Get('throws/:name')
  throws(@Param('name') name: string) {
    throw THROWN.get(name);
  }

  @Get('refuses/:code')
  refuses(@Param('code') code: ErrorCode) {
    throw new ApiError(code);
  }

  @Get('broken')
  @ZodResponse({ status: 200, type: NoteDto })
  broken() {
    return { title: '', tags: ['Mona'] };
  }

  @Get('stream')
  async stream(@Res() reply: { raw: { write: (text: string) => void } }) {
    reply.raw.write('data: 1\n\n');
    await setTimeout(50);
    throw new Error('the model stopped');
  }
}

@Module({
  controllers: [ProbeController],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  ],
})
class ProbeModule {}

let app: NestFastifyApplication;
let output = '';

beforeAll(async () => {
  const write = (line: string) => void (output += line);
  const log = createLogger({ service: 'api', level: 'info', destination: { write } });
  const module = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter({ bodyLimit: 1000 }),
    { logger: false },
  );
  observeRequests(app.getHttpAdapter().getInstance(), log);
  app.useGlobalFilters(new ProblemFilter(log));
  await app.listen(0, '127.0.0.1');
});

beforeEach(() => {
  output = '';
});

afterAll(() => app.close());

async function problemOf(request: Parameters<NestFastifyApplication['inject']>[0]) {
  const response = await app.inject(request as object);
  expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(response.headers['cache-control']).toBe('no-store');
  const problem = problemSchema.strict().parse(response.json());
  expect(problem.status).toBe(response.statusCode);
  expect(problem.request_id).toBe(response.headers['x-request-id']);
  return { problem, headers: response.headers };
}

const post = (payload: string, type = 'application/json') => ({
  method: 'POST' as const,
  url: '/probe',
  payload,
  headers: { 'content-type': type },
});

test('every code has its HTTP status', async () => {
  const codes: Record<number, ErrorCode[]> = {};
  for (const code of ERROR_CODES) {
    const { problem } = await problemOf({ method: 'GET', url: `/probe/refuses/${code}` });
    expect(problem.code).toBe(code);
    (codes[problem.status] ??= []).push(code);
  }
  expect(codes).toEqual({
    400: ['E_UNKNOWN_COMMAND', 'E_INVALID_ARGS', 'E_INVALID_REQUEST'],
    401: ['E_UNAUTHENTICATED', 'E_SESSION_REVOKED'],
    403: [
      'E_NOT_CLIENT_CALLABLE',
      'E_SERVER_OWNED',
      'E_STEP_UP_REQUIRED',
      'E_DEVICE_RESTRICTED',
      'E_FORBIDDEN',
      'E_TENANT_MISMATCH',
    ],
    404: ['E_NOT_FOUND'],
    409: [
      'E_ALREADY_EXISTS',
      'E_CONFLICT_NATURAL_KEY',
      'E_WORKSPACE_PERSONAL_LOCKED',
      'E_STATUS_TRANSITION',
      'E_ITEM_PARENT',
      'E_REMINDER_NO_DUE',
      'E_RECURRENCE',
      'E_PERSON_MERGED',
      'E_DEPENDENCY_REJECTED',
      'E_MODEL_UNEVALUATED',
      'E_BUDGET_CAPPED',
    ],
    413: ['E_TOO_LARGE'],
    422: ['E_MODEL_CAPABILITY', 'E_MODEL_UNAVAILABLE'],
    426: ['E_CLIENT_TOO_OLD'],
    429: ['E_RATE_LIMITED'],
    500: ['E_INTERNAL'],
    503: ['E_UNAVAILABLE'],
  });
});

test('an invalid body names the fields and not their values', async () => {
  const { problem } = await problemOf(post('{"title":"","tags":["a",7,"منى"]}'));
  expect(problem).toMatchObject({
    title: 'Bad Request',
    status: 400,
    code: 'E_INVALID_REQUEST',
    fields: ['title', 'tags.1'],
  });
  const unknownKey = await problemOf(post('{"title":"x","منى":1}'));
  expect(JSON.stringify(unknownKey.problem)).not.toContain('منى');
  const record = await problemOf(post('{"title":"x","counts":{"call Mona":"many"}}'));
  expect(record.problem.fields).toEqual(['counts.*']);
});

test.each([
  ['a body that is not JSON', post('{"title": call Mona'), 400, 'E_INVALID_REQUEST'],
  ['a body that is too large', post(`{"title":"${'x'.repeat(2000)}"}`), 413, 'E_TOO_LARGE'],
  ['another type of body', post('<note/>', 'text/xml'), 415, 'E_INVALID_REQUEST'],
  ['an unknown address', { method: 'GET' as const, url: '/mona?q=1' }, 404, 'E_NOT_FOUND'],
])('%s is refused in the same format', async (_name, request, status, code) => {
  const { problem } = await problemOf(request);
  expect(problem).toMatchObject({ status, code });
  expect(JSON.stringify(problem)).not.toMatch(/mona/i);
});

test('refusals carry what the client needs', async () => {
  const limited = await problemOf({ method: 'GET', url: '/probe/throws/limited' });
  expect(limited.problem.status).toBe(429);
  expect(limited.headers['retry-after']).toBe('30');
  const command = await problemOf({ method: 'GET', url: '/probe/throws/command' });
  expect(command.problem).toMatchObject({ code: 'E_INVALID_ARGS', fields: ['patch.locale'] });
  expect(output).not.toContain('Unexpected error');
});

test.each(['throws/bug', 'throws/text', 'throws/nothing', 'throws/foreign', 'broken'])(
  '%s is our mistake: logged, and the client learns nothing about it',
  async (path) => {
    const { problem } = await problemOf({ method: 'GET', url: `/probe/${path}` });
    const { request_id, ...rest } = problem;
    expect(rest).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      code: 'E_INTERNAL',
    });
    expect(output).toContain('Unexpected error');
    expect(output).toContain(request_id);
    expect(output).not.toMatch(/منى|Mona/);
  },
);

test('an error in the middle of a stream cuts it', async () => {
  const response = await fetch(`${await app.getUrl()}/probe/stream`);
  expect(response.status).toBe(200);
  await expect(response.text()).rejects.toThrow();
  expect(output).toContain('Unexpected error');
});
