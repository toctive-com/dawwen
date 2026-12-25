// SPDX-License-Identifier: AGPL-3.0-only
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  checkService,
  checkStacks,
  environmentsOf,
  interpolate,
  readEnvFile,
  templateVariables,
} from './service-env.ts';

describe('interpolate', () => {
  test.each([
    ['${A}', { A: 'a' }, 'a', []],
    ['${A}', {}, '', []],
    ['${A:-x}', { A: '' }, 'x', []],
    ['${A-x}', { A: '' }, '', []],
    ['${A-x}', {}, 'x', []],
    ['${A:?why}', { A: 'a' }, 'a', []],
    ['${A:?why}', { A: '' }, '', ['A']],
    ['${A?}', { A: '' }, '', []],
    ['pre-$${A}-${B:-b}', { A: 'a' }, 'pre-${A}-b', []],
    ['postgres://u:${P:?}@db/x', { P: 'p' }, 'postgres://u:p@db/x', []],
  ])('%s with %j', (value, variables, expected, missing) => {
    expect(interpolate(value, variables)).toEqual({ value: expected, missing });
  });
});

test('merges the environments of the files, the later file winning per variable', () => {
  const base = `
services:
  api:
    environment:
      A: \${A:?}
      B: '1'
  web: {}
`;
  const overlay = `
services:
  api:
    environment:
      B: ''
      C: 2
  edge:
    environment: [D=x=y, E]
`;
  expect(Object.fromEntries(environmentsOf([base, overlay]))).toEqual({
    api: { A: '${A:?}', B: '', C: '2' },
    web: {},
    edge: { D: 'x=y', E: '' },
  });
});

test('reads an env file, skipping comments', () => {
  expect(readEnvFile('# A comment\nA=1\n# B=2\n\nC=[{"k":"v"}]\nD=\n')).toEqual({
    A: '1',
    C: '[{"k":"v"}]',
    D: '',
  });
});

test('finds the variables of the web templates', () => {
  const root = resolve(import.meta.dirname, '../..');
  expect(templateVariables(join(root, 'infra/web'))).toEqual([
    'WELL_KNOWN_ANDROID_CERT_SHA256',
    'WELL_KNOWN_ANDROID_PACKAGE',
    'WELL_KNOWN_APPLE_APP_IDS',
  ]);
});

describe('checkService', () => {
  const schema = z
    .object({
      DATABASE_URL: z.url(),
      ENVIRONMENT: z.enum(['development', 'production']).default('development'),
      KEY: z.string().optional(),
      PORT: z.string().default('8080'),
    })
    .superRefine((env, context) => {
      if (env.ENVIRONMENT !== 'development' && env.KEY === undefined) {
        context.addIssue({ code: 'custom', path: ['KEY'], message: 'needed' });
      }
    });
  const environment = {
    DATABASE_URL: 'postgres://app:${PASSWORD:?}@postgres/db',
    ENVIRONMENT: '${ENVIRONMENT:?}',
    KEY: '${KEY:?}',
  };
  const variables = { PASSWORD: 'p', ENVIRONMENT: 'production', KEY: 'k' };
  const check = (changes: Partial<Parameters<typeof checkService>[0]> = {}) =>
    checkService({
      label: 'prod api',
      environment,
      schema,
      keep: { PORT: 'the image listens on 8080' },
      variables,
      ...changes,
    });

  test('accepts a service that gets what its schema reads', () => {
    expect(check()).toEqual([]);
  });

  test('fails on a variable of the schema that the Compose file does not pass', () => {
    expect(check({ keep: {} })).toEqual([
      'prod api: does not pass PORT; pass it, or keep its default with a reason',
    ]);
  });

  test('fails on a variable the schema does not read; the proxy settings only where Node reads them', () => {
    const extra = { ...environment, OTHER: 'x', HTTPS_PROXY: 'http://egress-proxy:3128' };
    expect(check({ environment: extra })).toEqual([
      'prod api: passes OTHER, which its env schema does not read',
      'prod api: passes HTTPS_PROXY, which its env schema does not read',
    ]);
    expect(check({ environment: extra, node: true })).toEqual([
      'prod api: passes OTHER, which its env schema does not read',
    ]);
  });

  test('fails on a kept default that is passed after all, or that the schema lost', () => {
    expect(check({ keep: { PORT: 'x', KEY: 'x', GONE: 'x' } })).toEqual([
      'prod api: passes KEY, kept at its default',
      'prod api: keeps GONE, which its schema does not have',
    ]);
  });

  test('fails on a required Compose variable without a value', () => {
    expect(check({ variables: { ...variables, PASSWORD: '' } })).toEqual([
      'prod api: DATABASE_URL needs ${PASSWORD}',
    ]);
  });

  test('catches what only production needs, reading an empty value as not set', () => {
    const optional = { ...environment, KEY: '${KEY:-}' };
    expect(check({ environment: optional, variables: { ...variables, KEY: '' } })).toEqual([
      'prod api: KEY is needed',
    ]);
    expect(
      check({
        environment: optional,
        variables: { ...variables, KEY: '', ENVIRONMENT: 'development' },
      }),
    ).toEqual([]);
  });
});

// Importing the env modules of the apps takes several seconds on a busy runner, hence the longer timeout.
test('every service of production, staging and the browser tests gets what its code reads', async () => {
  expect(await checkStacks()).toEqual([]);
}, 60_000);
