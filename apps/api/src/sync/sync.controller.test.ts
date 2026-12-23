// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import type { AuthDatabase, Database } from '@dawwen/db';
import { createMemoryMailer } from '@dawwen/notify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../app.js';
import { createTokenKeys, generateSigningKeys, type TokenClaims } from '../auth/keys.js';
import { createOpenApiDocument } from '../openapi.js';

const id = (n: number) => `01900000-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const claims: TokenClaims = { tenant_id: id(1), sub: id(2), device_id: id(3) };

/** Every device has a live session: the checks against the sign-in tables are in auth/sessions.integration.test.ts. */
const authDb = {
  withTenant: () => Promise.resolve('live'),
  close: () => Promise.resolve(),
} as unknown as AuthDatabase;
const withTenant = vi.fn();
const database = { withTenant, close: () => Promise.resolve() } as unknown as Database;

let app: NestFastifyApplication;
let phone: string;
beforeAll(async () => {
  const keys = await createTokenKeys(await generateSigningKeys());
  phone = `Bearer ${await keys.sign('api', claims, new Date())}`;
  app = await createApp({
    auth: {
      keys,
      mailer: createMemoryMailer(),
      clock: () => new Date(),
      db: authDb,
      webOrigin: 'http://localhost:8081',
      hashKey: randomBytes(32),
    },
    database,
    oldestBuilds: { ios: 40 },
  });
  await app.init();
});
afterAll(() => app.close());
beforeEach(() => withTenant.mockReset());

const body = {
  sent_at: '2026-12-23T09:30:00.000Z',
  commands: [
    {
      id: id(10),
      name: 'settings.update',
      v: 1,
      args: { group: 'general', patch: { numerals: 'arab' } },
      client_seq: 1,
      issued_at: '2026-12-23T09:00:00.000Z',
      device_id: id(3),
      build_id: 'ios-39',
    },
  ],
};

const upload = (headers: Record<string, string>, payload: object = body) =>
  app.inject({ method: 'POST', url: '/v1/sync/upload', headers, payload });

test('an upload without a session is refused', async () => {
  const response = await upload({ 'x-dawwen-build': 'ios-41' });
  expect(response.statusCode).toBe(401);
  expect(response.json()).toMatchObject({ code: 'E_UNAUTHENTICATED' });
  expect((await upload({ authorization: 'Bearer not-a-token' })).statusCode).toBe(401);
  // Who is not signed in learns nothing about builds.
  expect((await upload({ 'x-dawwen-build': 'ios-39' })).statusCode).toBe(401);
  expect(withTenant).not.toHaveBeenCalled();
});

test('[F0.5-AC12] an app that is too old gets 426 before any command runs', async () => {
  const response = await upload({ authorization: phone, 'x-dawwen-build': 'ios-39' });
  expect(response.statusCode).toBe(426);
  expect(response.json()).toMatchObject({ code: 'E_CLIENT_TOO_OLD' });
  expect(withTenant).not.toHaveBeenCalled();
});

test.each([
  ['no commands', { ...body, commands: [] }, 'commands'],
  [
    'a command without an id',
    { ...body, commands: [{ ...body.commands[0], id: 'x' }] },
    'commands.0.id',
  ],
  ['no time of sending', { commands: body.commands }, 'sent_at'],
])('a batch with %s is not valid', async (_, payload, field) => {
  const response = await upload({ authorization: phone, 'x-dawwen-build': 'ios-41' }, payload);
  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: [field] });
  expect(withTenant).not.toHaveBeenCalled();
});

test('the route is in the OpenAPI document with its body and answer', () => {
  const operation = createOpenApiDocument(app).paths['/v1/sync/upload']?.post;
  expect(operation?.operationId).toBe('uploadCommands');
  expect(operation?.responses['200']).toMatchObject({
    content: {
      'application/json': { schema: { $ref: '#/components/schemas/UploadOutcomes_Output' } },
    },
  });
  expect(operation?.parameters).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'X-Dawwen-Build', in: 'header' })]),
  );
});
