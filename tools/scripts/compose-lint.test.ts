// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import {
  type ComposeFile,
  type Exemption,
  interpolate,
  lintCompose,
  lintComposeText,
  lintResources,
  loadExemptions,
  maxConnectionsOf,
  readComposeText,
} from './compose-lint.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures/compose-lint');
const valid = () => readComposeText(readFileSync(join(FIXTURES, 'valid.yml'), 'utf8'));

/** Applies an overlay: maps merge, a `null` value takes the key away, anything else replaces it. */
function overlay(base: unknown, change: unknown): unknown {
  if (change === null || typeof change !== 'object' || Array.isArray(change)) return change;
  const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(change)) {
    result[key] = value === null ? undefined : overlay(result[key], value);
  }
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== undefined));
}

const fixture = (name: string) =>
  overlay(valid(), parse(readFileSync(join(FIXTURES, `${name}.yml`), 'utf8'))) as ComposeFile;

test('the valid fixture has no problems', () => {
  expect(lintCompose(valid())).toEqual([]);
});

describe('[F0.6-AC9] a service that breaks a rule fails the lint, naming the service', () => {
  test.each([
    ['root-user', 'postgres: runs as root'],
    ['no-user', 'api: runs as root or has no `user:`'],
    ['writable-root', 'worker: has no `read_only: true`'],
    ['capabilities', 'api: does not drop all capabilities'],
    ['cap-add', 'worker: adds capabilities'],
    ['new-privileges', 'api: has no `security_opt: [no-new-privileges:true]`'],
    ['no-pids-limit', 'sandbox: has no `pids_limit`'],
    ['no-memory', 'worker: has no `mem_limit`'],
    ['no-oom-score', 'postgres: has no `oom_score_adj`'],
    ['restart', 'api: has no `restart: unless-stopped`'],
    ['privileged', 'worker: is privileged'],
    ['docker-socket', 'api: mounts the Docker socket'],
    ['postgres-port', 'postgres: publishes a port'],
    ['pool-budget', 'api, worker: need 35 connections'],
    ['connection-label', 'migrate, api, worker: need 41 connections'],
    ['second-worker', 'migrate, api, worker: need 72 connections'],
    ['undeclared-connections', 'migrate: connects to Postgres but declares no connections'],
    ['network-mode', 'worker: uses network_mode: service:egress-proxy'],
    ['api-open-network', 'api: is on egress, a network with a route to the internet'],
    ['worker-default-network', 'worker: is on default, a network with a route to the internet'],
    ['worker-no-proxy', 'worker: does not send its requests through egress-proxy'],
    ['sandbox-network', 'sandbox: has a network'],
    ['sandbox-secret', 'sandbox: gets secrets (DATABASE_URL)'],
    ['sandbox-env', 'sandbox: gets S3_ENDPOINT; a sandbox gets only'],
    ['sandbox-volume', 'sandbox: mounts /spool, /data; a sandbox mounts only the spool'],
    ['sandbox-cpus', 'sandbox: has no CPU quota'],
    ['sandbox-user', 'sandbox: runs as 65532:65532; a sandbox runs as 65533:65532'],
    ['worker-sandbox-user', 'worker: runs as 65533, the user of the sandboxes; only they may'],
    ['api-sandbox-user', 'api: runs as 65533, the user of the sandboxes; only they may'],
    ['worker-user', 'worker: runs as 65532:1000; the worker runs as 65532:65532'],
    ['worker-signing-key', 'worker: gets JWT_SIGNING_KEY_PEM; only api may hold the signing key'],
    ['worker-signing-key-renamed', 'worker: gets SESSION_KEY; only api may hold the signing key'],
  ])('%s', (name, problem) => {
    const problems = lintCompose(fixture(name));
    expect(
      problems.some((line) => line.startsWith(problem)),
      problems.join('\n'),
    ).toBe(true);
  });
});

describe('exemptions', () => {
  const exemption = (service: string, key: Exemption['key']): Exemption => ({
    service,
    key,
    reason: 'a reason that is long enough',
  });

  test('allow a missing key, and only that key of that service', () => {
    const file = fixture('writable-root');
    expect(lintCompose(file, { exemptions: [exemption('worker', 'read_only')] })).toEqual([]);
    expect(lintCompose(file, { exemptions: [exemption('api', 'read_only')] })).toContain(
      'worker: has no `read_only: true` and no exemption',
    );
  });

  test('that are not needed, or name no service, fail', () => {
    expect(lintCompose(valid(), { exemptions: [exemption('api', 'user')] })).toEqual([
      'api: has an exemption for user that it does not need',
    ]);
    expect(lintCompose(valid(), { exemptions: [exemption('cache', 'user')] })).toEqual([
      'cache: has an exemption for user, but there is no such service',
    ]);
  });

  test('never allow a privileged container', () => {
    const exemptions = (['user', 'read_only', 'cap_drop'] as const).map((key) =>
      exemption('worker', key),
    );
    expect(lintCompose(fixture('privileged'), { exemptions })).toContain('worker: is privileged');
  });

  test('the file of the repository is valid', () => {
    expect(() => loadExemptions()).not.toThrow();
  });
});

test('[F0.6-AC9] production and staging, as Coolify receives them, pass', () => {
  expect(lintResources()).toEqual({ 'dawwen-prod': [], 'dawwen-staging': [] });
});

test('a signing key passed on under another name is found before the variables are filled', () => {
  const text = readFileSync(join(FIXTURES, 'valid.yml'), 'utf8').replace(
    "DB_POOL_MAIN: '10'",
    "DB_POOL_MAIN: '10'\n      SESSION_KEY: ${JWT_SIGNING_KEY_PEM}",
  );
  expect(lintComposeText(text, { JWT_SIGNING_KEY_PEM: 'made-up' }, [])).toEqual([
    'worker: gets SESSION_KEY; only api may hold the signing key',
  ]);
});

test('max_connections comes from a -c of the command or from the config file of the image', () => {
  expect(maxConnectionsOf({ command: [] })).toBeUndefined();
  expect(maxConnectionsOf({ command: ['postgres', '-c', 'max_connections=40'] })).toBe(40);
  const production = ['postgres', '-c', 'config_file=/etc/postgresql/dawwen/production.conf'];
  expect(maxConnectionsOf({ command: production })).toBe(70);
  const staging = 'postgres -c config_file=/etc/postgresql/dawwen/small.conf';
  expect(maxConnectionsOf({ command: staging })).toBe(70);
});

test('variables are filled like Compose fills them', () => {
  const env = { SET: 'value', EMPTY: '' };
  expect(interpolate('${SET} ${SET:-x} ${EMPTY:-x} ${EMPTY-x} ${UNSET-x}', env)).toBe(
    'value value x  x',
  );
  expect(interpolate('${UNSET:?must be set} $${SET}', env)).toBe(' ${SET}');
});
