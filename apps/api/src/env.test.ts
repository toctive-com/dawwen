// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import { expect, test } from 'vitest';
import { authOptionsOf } from './auth/auth.options.js';
import { generateSigningKeys } from './auth/keys.js';
import { envSchema, oldestBuildsOf, passkeyPartyOf } from './env.js';

const DATABASE_URL = 'postgres://dawwen_app@localhost:5432/dawwen';
const AUTH_DATABASE_URL = 'postgres://dawwen_auth@localhost:5432/dawwen';
/** The variables without a default. */
const base = { DATABASE_URL, AUTH_DATABASE_URL };

test('every setting has a development default', () => {
  expect(parseEnv(envSchema, base)).toEqual({
    HOST: '0.0.0.0',
    PORT: 8080,
    DATABASE_URL,
    MIN_CLIENT_BUILD_IOS: 0,
    MIN_CLIENT_BUILD_ANDROID: 0,
    MIN_CLIENT_BUILD_WEB: 0,
    MIN_CLIENT_BUILD_DESKTOP: 0,
    AI_FAKE: false,
    LOG_LEVEL: 'info',
    ENVIRONMENT: 'development',
    MAIL_FROM: 'Dawwen <signin@dawwen.toctive.com>',
    AUTH_DATABASE_URL,
    WEB_ORIGIN: 'http://localhost:8081',
    DAWWEN_SIGNUP_MODE: 'closed',
  });
});

test('reads PORT and AI_FAKE', () => {
  expect(parseEnv(envSchema, { ...base, PORT: '18080', AI_FAKE: '1' })).toMatchObject({
    PORT: 18080,
    AI_FAKE: true,
  });
});

test.each(['0', '0x10', '1e3', '80.0', ' 80', '-1', '65536', 'abc'])('rejects PORT=%s', (PORT) => {
  expect(() => parseEnv(envSchema, { ...base, PORT })).toThrow(/PORT: /);
});

test('rejects an unclear AI_FAKE instead of guessing', () => {
  expect(() => parseEnv(envSchema, { ...base, AI_FAKE: 'maybe' })).toThrow(/AI_FAKE: /);
});

test('reads the oldest build of every app', () => {
  const env = parseEnv(envSchema, {
    ...base,
    MIN_CLIENT_BUILD_IOS: '1',
    MIN_CLIENT_BUILD_ANDROID: '2',
    MIN_CLIENT_BUILD_WEB: '3',
    MIN_CLIENT_BUILD_DESKTOP: '4',
  });
  expect(oldestBuildsOf(env)).toEqual({ ios: 1, android: 2, web: 3, desktop: 4 });
  expect(() => parseEnv(envSchema, { ...base, MIN_CLIENT_BUILD_IOS: '1e3' })).toThrow(
    /MIN_CLIENT_BUILD_IOS/,
  );
});

test('staging and production need the signing key and the mail provider', () => {
  expect(() => parseEnv(envSchema, { ...base, ENVIRONMENT: 'production' })).toThrow(
    /AUTH_HASH_KEY: missing\n {2}JWT_SIGNING_KEY_PEM: missing\n {2}JWT_SIGNING_KID: missing\n {2}JWT_PUBLIC_KEYS: missing\n {2}RESEND_API_KEY: missing/,
  );
});

test('reads the signing keys, also as one line, and uses them', async () => {
  const keys = await generateSigningKeys();
  const env = parseEnv(envSchema, {
    ...base,
    ENVIRONMENT: 'production',
    AUTH_HASH_KEY: Buffer.alloc(32, 7).toString('base64'),
    JWT_SIGNING_KEY_PEM: keys.privateKeyPem.replaceAll('\n', String.raw`\n`),
    JWT_SIGNING_KID: keys.kid,
    JWT_PUBLIC_KEYS: JSON.stringify(keys.publicKeys),
    JWT_MIN_IAT: '2026-12-23T10:00:00Z',
    RESEND_API_KEY: 're_test_key',
  });
  expect(env.DAWWEN_SIGNUP_MODE).toBe('closed');
  expect(env.JWT_SIGNING_KEY_PEM).toBe(keys.privateKeyPem);
  expect(env.JWT_MIN_IAT).toEqual(new Date('2026-12-23T10:00:00Z'));
  const { keys: tokenKeys } = await authOptionsOf(env);
  expect(tokenKeys.jwks.keys.map(({ kid }) => kid)).toEqual([keys.kid]);
});

test('refuses keys that are not public RSA keys', () => {
  const jwk = { kty: 'RSA', kid: '202612-0011aabb', n: 'x', e: 'AQAB', d: 'private' };
  expect(() => parseEnv(envSchema, { ...base, JWT_PUBLIC_KEYS: JSON.stringify([jwk]) })).toThrow(
    /JWT_PUBLIC_KEYS/,
  );
  expect(() => parseEnv(envSchema, { ...base, JWT_PUBLIC_KEYS: '{' })).toThrow(
    /JWT_PUBLIC_KEYS: not JSON/,
  );
  expect(() => parseEnv(envSchema, { ...base, JWT_SIGNING_KID: 'current' })).toThrow(
    /JWT_SIGNING_KID/,
  );
});

test('development prints mails instead of sending them', async () => {
  const printed: string[] = [];
  const { mailer } = await authOptionsOf(parseEnv(envSchema, base), undefined, (text) =>
    printed.push(text),
  );
  await mailer.send({ to: 'owner@example.com', subject: 'Hi', text: 'Code\n', html: '' });
  expect(printed.join('')).toContain('Email to owner@example.com: Hi');
});

test('reads both databases, the web origin and the hash key', () => {
  expect(() => parseEnv(envSchema, {})).toThrow(
    /DATABASE_URL: missing\n {2}AUTH_DATABASE_URL: missing/,
  );
  expect(() => parseEnv(envSchema, { ...base, DATABASE_URL: 'https://example.com' })).toThrow(
    /DATABASE_URL/,
  );
  const env = parseEnv(envSchema, {
    ...base,
    WEB_ORIGIN: 'https://dawwen.toctive.com/',
    AUTH_HASH_KEY: Buffer.alloc(32, 1).toString('base64'),
  });
  expect(env.WEB_ORIGIN).toBe('https://dawwen.toctive.com');
  expect(env.AUTH_HASH_KEY).toEqual(Buffer.alloc(32, 1));
  expect(() =>
    parseEnv(envSchema, { ...base, AUTH_HASH_KEY: Buffer.alloc(16).toString('base64') }),
  ).toThrow(/AUTH_HASH_KEY: needs 32 bytes/);
});

test('production never lets anybody sign up, staging and development may', () => {
  const production = { ...base, ENVIRONMENT: 'production' };
  for (const DAWWEN_SIGNUP_MODE of ['invite', 'open']) {
    expect(() => parseEnv(envSchema, { ...production, DAWWEN_SIGNUP_MODE })).toThrow(
      /DAWWEN_SIGNUP_MODE: must be closed in production/,
    );
    expect(parseEnv(envSchema, { ...base, DAWWEN_SIGNUP_MODE }).DAWWEN_SIGNUP_MODE).toBe(
      DAWWEN_SIGNUP_MODE,
    );
  }
  expect(() => parseEnv(envSchema, { ...base, DAWWEN_SIGNUP_MODE: 'everyone' })).toThrow(
    /DAWWEN_SIGNUP_MODE/,
  );
});

test('the passkey RP id is the host of the web app or a parent domain of it (D-014)', () => {
  const production = { ...base, WEB_ORIGIN: 'https://dawwen.toctive.com' };
  expect(passkeyPartyOf(parseEnv(envSchema, production))).toEqual({
    rpId: 'dawwen.toctive.com',
    origin: 'https://dawwen.toctive.com',
  });
  expect(passkeyPartyOf(parseEnv(envSchema, base))).toEqual({
    rpId: 'localhost',
    origin: 'http://localhost:8081',
  });
  expect(
    passkeyPartyOf(parseEnv(envSchema, { ...production, WEBAUTHN_RP_ID: 'toctive.com' })).rpId,
  ).toBe('toctive.com');
  for (const WEBAUTHN_RP_ID of ['example.com', 'octive.com', 'https://dawwen.toctive.com']) {
    expect(() => parseEnv(envSchema, { ...production, WEBAUTHN_RP_ID })).toThrow(/WEBAUTHN_RP_ID/);
  }
});

test('DAWWEN_MASTER_KEY becomes a keyring, and a wrong one is refused without its value', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  expect(
    parseEnv(envSchema, { ...base, DAWWEN_MASTER_KEY: `1:${key}` }).DAWWEN_MASTER_KEY?.current,
  ).toBe(1);
  const wrong = 'not-a-master-key-value';
  expect(() => parseEnv(envSchema, { ...base, DAWWEN_MASTER_KEY: wrong })).toThrow(
    /DAWWEN_MASTER_KEY: /,
  );
  try {
    parseEnv(envSchema, { ...base, DAWWEN_MASTER_KEY: wrong });
  } catch (error) {
    expect(String(error)).not.toContain(wrong);
  }
});
