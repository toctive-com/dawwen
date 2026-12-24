// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { composeEnvSchema } from './compose-env.ts';
import { ENV_SCHEMA, envSchemaOf, renderEnvSchema, variablesByService } from './env-schema.ts';

const compose = `
services:
  api:
    image: api:\${TAG:?}
    environment:
      DATABASE_URL: postgres://app:\${DB_PASSWORD:?}@postgres/db
      LEVEL: \${LEVEL:-info}
      PRICE: $$5
  postgres:
    environment:
      DB_PASSWORD: \${DB_PASSWORD}
  cache: {}
`;

const schema = z.object({
  TAG: z.string().meta({ description: 'x', example: 'x' }),
  DB_PASSWORD: z.string().meta({ description: 'x', example: 'x', secret: true }),
  LEVEL: z.string().default('info').meta({ description: 'x' }),
});

test('[F0.6-AC7] lists the variables of each service by name, never a value', () => {
  expect(Object.fromEntries(variablesByService(compose))).toEqual({
    api: ['TAG', 'DB_PASSWORD', 'LEVEL'],
    postgres: ['DB_PASSWORD'],
    cache: [],
  });
  const lines = renderEnvSchema(compose, schema)
    .split('\n')
    .filter((line) => line && !line.startsWith('#'));
  expect(lines.map((line) => line.split(/\s+/))).toEqual([
    ['[api]'],
    ['DB_PASSWORD', 'secret', 'required'],
    ['LEVEL', 'plain', 'optional'],
    ['TAG', 'plain', 'required'],
    ['[postgres]'],
    ['DB_PASSWORD', 'secret', 'required'],
  ]);
});

test('fails on a variable without a schema, and on one that no service uses', () => {
  expect(() => renderEnvSchema(`${compose}\n  extra:\n    image: \${OTHER}`, schema)).toThrow(
    /OTHER/,
  );
  const more = schema.extend({ UNUSED: z.string().meta({ description: 'x', example: 'x' }) });
  expect(() => renderEnvSchema(compose, more)).toThrow(/UNUSED/);
});

test('the committed file matches the Compose file (`pnpm env:example`)', () => {
  const root = resolve(import.meta.dirname, '../..');
  expect(readFileSync(join(root, ENV_SCHEMA), 'utf8')).toBe(envSchemaOf(root, composeEnvSchema));
});
