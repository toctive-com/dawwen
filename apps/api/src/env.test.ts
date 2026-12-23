// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import { expect, test } from 'vitest';
import { authOptionsOf } from './auth/auth.options.js';
import { generateSigningKeys } from './auth/keys.js';
import { envSchema, oldestBuildsOf } from './env.js';

test('every setting has a development default', () => {
  expect(parseEnv(envSchema, {})).toEqual({
    HOST: '0.0.0.0',
    PORT: 8080,
    MIN_CLIENT_BUILD_IOS: 0,
    MIN_CLIENT_BUILD_ANDROID: 0,
    MIN_CLIENT_BUILD_WEB: 0,
    MIN_CLIENT_BUILD_DESKTOP: 0,
    AI_FAKE: false,
    LOG_LEVEL: 'info',
    ENVIRONMENT: 'development',
    MAIL_FROM: 'Dawwen <signin@dawwen.toctive.com>',
  });
});

test('reads PORT and AI_FAKE', () => {
  expect(parseEnv(envSchema, { PORT: '18080', AI_FAKE: '1' })).toMatchObject({
    PORT: 18080,
    AI_FAKE: true,
  });
});

test.each(['0', '0x10', '1e3', '80.0', ' 80', '-1', '65536', 'abc'])('rejects PORT=%s', (PORT) => {
  expect(() => parseEnv(envSchema, { PORT })).toThrow(/PORT: /);
});

test('rejects an unclear AI_FAKE instead of guessing', () => {
  expect(() => parseEnv(envSchema, { AI_FAKE: 'maybe' })).toThrow(/AI_FAKE: /);
});

test('reads the oldest build of every app', () => {
  const env = parseEnv(envSchema, {
    MIN_CLIENT_BUILD_IOS: '1',
    MIN_CLIENT_BUILD_ANDROID: '2',
    MIN_CLIENT_BUILD_WEB: '3',
    MIN_CLIENT_BUILD_DESKTOP: '4',
  });
  expect(oldestBuildsOf(env)).toEqual({ ios: 1, android: 2, web: 3, desktop: 4 });
  expect(() => parseEnv(envSchema, { MIN_CLIENT_BUILD_IOS: '1e3' })).toThrow(
    /MIN_CLIENT_BUILD_IOS/,
  );
});

test('staging and production need the signing key and the mail provider', () => {
  expect(() => parseEnv(envSchema, { ENVIRONMENT: 'production' })).toThrow(
    /JWT_SIGNING_KEY_PEM: missing\n {2}JWT_SIGNING_KID: missing\n {2}JWT_PUBLIC_KEYS: missing\n {2}RESEND_API_KEY: missing/,
  );
});

test('reads the signing keys, also as one line, and uses them', async () => {
  const keys = await generateSigningKeys();
  const env = parseEnv(envSchema, {
    ENVIRONMENT: 'production',
    JWT_SIGNING_KEY_PEM: keys.privateKeyPem.replaceAll('\n', String.raw`\n`),
    JWT_SIGNING_KID: keys.kid,
    JWT_PUBLIC_KEYS: JSON.stringify(keys.publicKeys),
    JWT_MIN_IAT: '2026-12-23T10:00:00Z',
    RESEND_API_KEY: 're_test_key',
  });
  expect(env.JWT_SIGNING_KEY_PEM).toBe(keys.privateKeyPem);
  expect(env.JWT_MIN_IAT).toEqual(new Date('2026-12-23T10:00:00Z'));
  const { keys: tokenKeys } = await authOptionsOf(env);
  expect(tokenKeys.jwks.keys.map(({ kid }) => kid)).toEqual([keys.kid]);
});

test('refuses keys that are not public RSA keys', () => {
  const jwk = { kty: 'RSA', kid: '202612-0011aabb', n: 'x', e: 'AQAB', d: 'private' };
  expect(() => parseEnv(envSchema, { JWT_PUBLIC_KEYS: JSON.stringify([jwk]) })).toThrow(
    /JWT_PUBLIC_KEYS/,
  );
  expect(() => parseEnv(envSchema, { JWT_PUBLIC_KEYS: '{' })).toThrow(/JWT_PUBLIC_KEYS: not JSON/);
  expect(() => parseEnv(envSchema, { JWT_SIGNING_KID: 'current' })).toThrow(/JWT_SIGNING_KID/);
});

test('development prints mails instead of sending them', async () => {
  const printed: string[] = [];
  const { mailer } = await authOptionsOf(parseEnv(envSchema, {}), (text) => printed.push(text));
  await mailer.send({ to: 'owner@example.com', subject: 'Hi', text: 'Code\n', html: '' });
  expect(printed.join('')).toContain('Email to owner@example.com: Hi');
});
