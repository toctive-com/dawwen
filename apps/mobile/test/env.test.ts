// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import { envSchema } from '../src/env';

test('development needs no configuration', () => {
  expect(parseEnv(envSchema, {})).toEqual({
    APP_VARIANT: 'development',
    EXPO_PUBLIC_API_URL: 'http://localhost:8080',
    EXPO_PUBLIC_POWERSYNC_URL: 'http://localhost:8180',
    EXPO_PUBLIC_BUILD_NUMBER: '0',
  });
});

test('a production build cannot silently point at localhost', () => {
  expect(() => parseEnv(envSchema, { APP_VARIANT: 'production' })).toThrow(/EXPO_PUBLIC_API_URL/);
  const api = { APP_VARIANT: 'production', EXPO_PUBLIC_API_URL: 'https://api.example.com' };
  expect(() => parseEnv(envSchema, api)).toThrow(/EXPO_PUBLIC_POWERSYNC_URL/);
  const env = { ...api, EXPO_PUBLIC_POWERSYNC_URL: 'https://sync.example.com' };
  expect(parseEnv(envSchema, env)).toMatchObject({
    EXPO_PUBLIC_API_URL: 'https://api.example.com',
    EXPO_PUBLIC_POWERSYNC_URL: 'https://sync.example.com',
  });
});

test('a build number is a whole number without leading zeros, like the server reads it', () => {
  expect(parseEnv(envSchema, { EXPO_PUBLIC_BUILD_NUMBER: '42' }).EXPO_PUBLIC_BUILD_NUMBER).toBe(
    '42',
  );
  expect(() => parseEnv(envSchema, { EXPO_PUBLIC_BUILD_NUMBER: '042' })).toThrow(
    /EXPO_PUBLIC_BUILD_NUMBER/,
  );
});
