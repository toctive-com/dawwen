// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import { envSchema } from '../src/env';

test('development needs no configuration', () => {
  expect(parseEnv(envSchema, {})).toEqual({
    APP_VARIANT: 'development',
    EXPO_PUBLIC_API_URL: 'http://localhost:8080',
  });
});

test('a production build cannot silently point at localhost', () => {
  expect(() => parseEnv(envSchema, { APP_VARIANT: 'production' })).toThrow(/EXPO_PUBLIC_API_URL/);
  const env = { APP_VARIANT: 'production', EXPO_PUBLIC_API_URL: 'https://api.example.com' };
  expect(parseEnv(envSchema, env).EXPO_PUBLIC_API_URL).toBe('https://api.example.com');
});
