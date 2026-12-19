// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import { expect, test } from 'vitest';
import { envSchema } from './env.js';

test('every setting has a development default', () => {
  expect(parseEnv(envSchema, {})).toEqual({
    HOST: '0.0.0.0',
    PORT: 8080,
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
