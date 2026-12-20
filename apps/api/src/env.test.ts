// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import { expect, test } from 'vitest';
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
