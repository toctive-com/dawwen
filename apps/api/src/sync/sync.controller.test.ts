// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import type { AuthDatabase, Database } from '@dawwen/db';
import { createMemoryMailer } from '@dawwen/notify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../app.js';
import {
  createTokenKeys,
  generateSigningKeys,
  type TokenClaims,
  type TokenKeys,
} from '../auth/keys.js';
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

const NOW = new Date('2026-12-24T09:00:00.000Z');

let app: NestFastifyApplication;
let phone: string;
let keys: TokenKeys;
beforeAll(async () => {
  keys = await createTokenKeys(await generateSigningKeys());
  phone = `Bearer ${await keys.sign('api', claims, NOW)}`;
  app = await createApp({
    auth: {
      keys,
      mailer: createMemoryMailer(),
      clock: () => NOW,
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

const syncToken = (headers: Record<string, string>) =>
  app.inject({ method: 'GET', url: '/v1/sync/token', headers });

describe('GET /v1/sync/token', () => {
  test('[F0.4-AC10] issues a token for PowerSync alone, with the claims of the session', async () => {
    const response = await syncToken({ authorization: phone, 'x-dawwen-build': 'ios-41' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const { token, expires_at } = response.json<{ token: string; expires_at: string }>();
    expect(expires_at).toBe('2026-12-24T09:10:00.000Z');
    const [header, payload] = [decodeProtectedHeader(token), decodeJwt(token)];
    expect(header).toMatchObject({ alg: 'RS256', kid: keys.jwks.keys[0]?.kid });
    expect(payload).toEqual({
      aud: 'powersync',
      sub: claims.sub,
      tenant_id: claims.tenant_id,
      device_id: claims.device_id,
      iat: NOW.getTime() / 1000,
      exp: NOW.getTime() / 1000 + 600,
    });
    expect(await keys.verify(token, 'powersync', NOW)).toEqual(claims);
    await expect(keys.verify(token, 'api', NOW)).rejects.toThrow();
  });

  test('[F0.4-AC10] the token it issues opens no API route', async () => {
    const response = await syncToken({ authorization: phone, 'x-dawwen-build': 'ios-41' });
    const { token } = response.json<{ token: string }>();
    const again = await syncToken({ authorization: `Bearer ${token}`, 'x-dawwen-build': 'ios-41' });
    expect(again.statusCode).toBe(401);
  });

  test('needs a session, and says nothing about builds without one', async () => {
    expect((await syncToken({ 'x-dawwen-build': 'ios-41' })).statusCode).toBe(401);
    expect((await syncToken({ 'x-dawwen-build': 'ios-39' })).statusCode).toBe(401);
  });

  test('[F0.5-AC12] an app that is too old gets 426 and no token', async () => {
    const response = await syncToken({ authorization: phone, 'x-dawwen-build': 'ios-39' });
    expect(response.statusCode).toBe(426);
    expect(response.json()).toMatchObject({ code: 'E_CLIENT_TOO_OLD' });
    const unnamed = await syncToken({ authorization: phone });
    expect(unnamed.statusCode).toBe(400);
  });

  test('is in the OpenAPI document', () => {
    const operation = createOpenApiDocument(app).paths['/v1/sync/token']?.get;
    expect(operation?.operationId).toBe('getSyncToken');
    expect(operation?.responses['200']).toMatchObject({
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/SyncToken_Output' } },
      },
    });
  });
});
