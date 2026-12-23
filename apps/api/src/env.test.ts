// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import { expect, test } from 'vitest';
import { envSchema, oldestBuildsOf } from './env.js';

const DATABASE_URL = 'postgres://dawwen_app:dawwen_app@localhost:54329/dawwen';

test('every setting but the database has a development default', () => {
  expect(() => parseEnv(envSchema, {})).toThrow(/DATABASE_URL/);
  expect(() => parseEnv(envSchema, { DATABASE_URL: 'https://example.com' })).toThrow(
    /DATABASE_URL/,
  );
  expect(parseEnv(envSchema, { DATABASE_URL })).toEqual({
    DATABASE_URL,
    HOST: '0.0.0.0',
    PORT: 8080,
    MIN_CLIENT_BUILD_IOS: 0,
    MIN_CLIENT_BUILD_ANDROID: 0,
    MIN_CLIENT_BUILD_WEB: 0,
    MIN_CLIENT_BUILD_DESKTOP: 0,
    AI_FAKE: false,
    LOG_LEVEL: 'info',
    ENVIRONMENT: 'development',
  });
});

test('reads PORT and AI_FAKE', () => {
  expect(parseEnv(envSchema, { DATABASE_URL, PORT: '18080', AI_FAKE: '1' })).toMatchObject({
    PORT: 18080,
    AI_FAKE: true,
  });
});

test.each(['0', '0x10', '1e3', '80.0', ' 80', '-1', '65536', 'abc'])('rejects PORT=%s', (PORT) => {
  expect(() => parseEnv(envSchema, { DATABASE_URL, PORT })).toThrow(/PORT: /);
});

test('rejects an unclear AI_FAKE instead of guessing', () => {
  expect(() => parseEnv(envSchema, { DATABASE_URL, AI_FAKE: 'maybe' })).toThrow(/AI_FAKE: /);
});

test('reads the oldest build of every app', () => {
  const env = parseEnv(envSchema, {
    DATABASE_URL,
    MIN_CLIENT_BUILD_IOS: '1',
    MIN_CLIENT_BUILD_ANDROID: '2',
    MIN_CLIENT_BUILD_WEB: '3',
    MIN_CLIENT_BUILD_DESKTOP: '4',
  });
  expect(oldestBuildsOf(env)).toEqual({ ios: 1, android: 2, web: 3, desktop: 4 });
  expect(() => parseEnv(envSchema, { DATABASE_URL, MIN_CLIENT_BUILD_IOS: '1e3' })).toThrow(
    /MIN_CLIENT_BUILD_IOS/,
  );
});
