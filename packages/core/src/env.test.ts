// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { z } from 'zod';
import { EnvError, parseEnv } from './env.js';

const schema = z.object({
  DATABASE_URL: z.url(),
  API_KEY: z.string().min(20),
  PORT: z.coerce.number().default(8080),
});

test('returns typed values and defaults, and drops unknown variables', () => {
  const env = { DATABASE_URL: 'postgres://db', API_KEY: 'k'.repeat(20), HOME: '/root' };
  expect(parseEnv(schema, env)).toEqual({
    DATABASE_URL: 'postgres://db',
    API_KEY: 'k'.repeat(20),
    PORT: 8080,
  });
});

test('names every missing and invalid variable at once, without its value', () => {
  const run = () => parseEnv(schema, { API_KEY: 'short-secret', PORT: 'abc' });
  expect(run).toThrow(EnvError);
  expect(run).toThrow(/DATABASE_URL: missing/);
  expect(run).toThrow(/API_KEY: .*20/);
  expect(run).toThrow(/PORT: /);
  expect(run).not.toThrow(/short-secret/);
});

test('an empty value counts as unset', () => {
  const env = { DATABASE_URL: '', API_KEY: 'k'.repeat(20), PORT: '' };
  expect(() => parseEnv(schema, env)).toThrow(/DATABASE_URL: missing/);
  expect(() => parseEnv(schema, env)).not.toThrow(/PORT/);
});
