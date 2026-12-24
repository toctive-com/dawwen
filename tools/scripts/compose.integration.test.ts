// SPDX-License-Identifier: AGPL-3.0-only
// Renders the Compose files with `docker compose config` (the Docker CLI only, no running Docker) and checks what
// T0.6-02 and T0.6-04 promise: 02-architecture §8.1 and §8.1.1. The hardening lint of §8.1.2 is T0.6-17.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { SANDBOX_UID, SPOOL_GID, SPOOL_UID } from '@dawwen/core';
import { composeEnvSchema, SECRET_VARIABLES } from './compose-env.ts';
import { parse } from 'yaml';
import { COMPOSE_DIR, generatedEnv, renderResource } from './coolify.ts';

interface Service {
  image: string;
  command?: string[];
  profiles?: string[];
  ports?: unknown[];
  environment?: Record<string, string | null>;
  depends_on?: Record<string, { condition: string }>;
  healthcheck?: { test: string[]; start_period?: string; disable?: boolean };
  restart?: string;
  stop_grace_period?: string;
  mem_limit?: number;
  mem_reservation?: number;
  cpu_shares?: number;
  cpus?: number;
  oom_score_adj?: number;
  networks?: Record<string, unknown>;
  network_mode?: string;
  volumes?: { type: string; source: string; target: string }[];
  read_only?: boolean;
  pids_limit?: number;
  tmpfs?: string[];
  user?: string;
}

interface Config {
  services: Record<string, Service>;
  networks?: Record<string, { internal?: boolean }>;
}

const FILES = {
  prod: ['docker-compose.yml'],
  staging: ['docker-compose.yml', 'compose.staging.yml'],
  dev: ['docker-compose.yml', 'compose.dev.yml'],
  e2e: ['docker-compose.yml', 'compose.e2e.yml'],
};

const scratch = mkdtempSync(join(tmpdir(), 'dawwen-compose-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The values of .env.example plus the generated ones, as Coolify would hold them. */
const envFile = join(scratch, 'generated.env');
writeFileSync(
  envFile,
  Object.entries(generatedEnv())
    .map(([key, value]) => `${key}=${value}\n`)
    .join(''),
);

function config(files: string[], extra: Record<string, string> = {}): Config {
  const output = execFileSync(
    'docker',
    [
      'compose',
      '--project-name',
      'dawwen-test',
      '--env-file',
      join(COMPOSE_DIR, '.env.example'),
      '--env-file',
      envFile,
      ...files.flatMap((file) => ['--file', resolve(COMPOSE_DIR, file)]),
      '--profile',
      '*',
      'config',
      '--format',
      'json',
    ],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...extra } },
  );
  const parsed = JSON.parse(output) as Config;
  // Docker writes sizes in bytes, sometimes as text.
  for (const service of Object.values(parsed.services)) {
    for (const key of ['mem_limit', 'mem_reservation'] as const) {
      if (service[key] !== undefined) service[key] = Number(service[key]);
    }
  }
  return parsed;
}

const MB = 1024 * 1024;
const PROXY_VARIABLES = ['NODE_USE_ENV_PROXY', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY'];
const SANDBOXES = ['sandbox', 'sandbox-long'];
const prod = config(FILES.prod);
const staging = config(FILES.staging);
const dev = config(FILES.dev);
const e2e = config(FILES.e2e);
/** Services that run all the time: not the one-shot and not those behind a profile. */
const running = ({ services }: Config) =>
  Object.entries(services).filter(([name, s]) => name !== 'migrate' && !s.profiles?.length);

test('the production, staging and development files are valid Compose', () => {
  for (const { services } of [prod, staging, dev]) {
    expect(Object.keys(services).sort()).toEqual([
      'api',
      'egress-proxy',
      'migrate',
      'objectstore',
      'postgres',
      'powersync',
      'powersync-compact',
      'sandbox',
      'sandbox-long',
      'web',
      'whatsapp-bridge',
      'worker',
    ]);
  }
});

test('the files use exactly the variables of tools/scripts/compose-env.ts, with the same defaults', () => {
  const text = Object.values(FILES)
    .flat()
    .map((file) => readFileSync(join(COMPOSE_DIR, file), 'utf8'))
    .join('\n')
    .replace(/^\s*#.*$/gm, '');
  const used = new Map<string, string | undefined>();
  for (const [, name, fallback] of text.matchAll(/\$\{(\w+)(?::-([^}]*)|:\?[^}]*)?\}/g)) {
    used.set(name as string, fallback ?? used.get(name as string));
  }
  expect([...used.keys()].sort()).toEqual(Object.keys(composeEnvSchema.shape).sort());
  for (const [name, fallback] of used) {
    if (fallback === undefined) continue;
    const schema = composeEnvSchema.shape[name as keyof typeof composeEnvSchema.shape];
    // An empty default stands for "not set" when the schema has none.
    expect(schema.parse(undefined) ?? '', name).toBe(fallback);
  }
});

// Importing the env modules of the apps takes several seconds on a busy runner, hence the longer timeout.
test('api and worker get every variable their schema requires, and no other', async () => {
  for (const service of ['api', 'worker']) {
    // Read like `pnpm env:example` does: tools may not import an app.
    const source = pathToFileURL(join(COMPOSE_DIR, `../../apps/${service}/src/env.ts`)).href;
    const { envSchema: schema } = (await import(source)) as { envSchema: z.ZodType };
    // The proxy settings are read by Node itself, not by the app (02-architecture §8.1.2 item 7).
    const given = Object.keys(prod.services[service]?.environment ?? {}).filter(
      (key) => !PROXY_VARIABLES.includes(key),
    );
    const json = z.toJSONSchema(schema, { io: 'input' });
    expect(
      given.filter((key) => !(key in (json.properties ?? {}))),
      service,
    ).toEqual([]);
    expect(
      (json.required ?? []).filter((key) => !given.includes(key)),
      service,
    ).toEqual([]);
  }
}, 30_000);

describe.each([
  ['production', prod],
  ['staging', staging],
])('%s', (environment, { services }) => {
  test('[F0.6-AC5] no service publishes a port; Postgres least of all', () => {
    for (const [name, service] of Object.entries(services))
      expect(service.ports, name).toBeUndefined();
  });

  test('every service has a memory limit and reservation, a CPU weight, an OOM score and a restart policy', () => {
    // Docker leaves out a score of 0, so its presence is read from the file Coolify receives.
    const resource = environment === 'production' ? 'dawwen-prod' : 'dawwen-staging';
    const sent = (parse(renderResource(resource).compose) as Config).services;
    for (const [name, s] of Object.entries(services)) {
      expect(s.mem_limit, name).toBeGreaterThan(0);
      expect(s.mem_reservation, name).toBeGreaterThan(0);
      expect(s.mem_reservation, name).toBeLessThanOrEqual(s.mem_limit ?? 0);
      expect(s.cpu_shares, name).toBeGreaterThan(0);
      expect(sent[name]?.oom_score_adj, name).toBeTypeOf('number');
      // The one-shot must stay exited once it has succeeded (SPIKE-15).
      expect(s.restart, name).toBe(name === 'migrate' ? 'no' : 'unless-stopped');
    }
  });

  test('migrate runs once Postgres is healthy, and api, worker and powersync only after it succeeded', () => {
    expect(services.migrate?.depends_on?.postgres?.condition).toBe('service_healthy');
    expect(services.migrate?.image).toBe(services.api?.image);
    expect(services.migrate?.command).toEqual(['dist/migrate.js']);
    for (const name of ['api', 'worker', 'powersync', 'powersync-compact']) {
      expect(services[name]?.depends_on?.migrate?.condition, name).toBe(
        'service_completed_successfully',
      );
      expect(services[name]?.depends_on?.postgres?.condition, name).toBe('service_healthy');
    }
  });

  test('Postgres is checked with pg_isready and given time to recover', () => {
    const postgres = services.postgres;
    expect(postgres?.healthcheck?.test.slice(0, 2)).toEqual(['CMD', 'pg_isready']);
    expect(postgres?.healthcheck?.start_period).toBe('1m0s');
    expect(postgres?.stop_grace_period).toBe('1m0s');
    expect(services.api?.stop_grace_period).toBe('1m15s');
    expect(services.worker?.stop_grace_period).toBe('1m15s');
  });

  test('services with a port have a health check', () => {
    for (const name of ['postgres', 'api', 'powersync', 'objectstore']) {
      expect(services[name]?.healthcheck?.test, name).toBeDefined();
      expect(services[name]?.healthcheck?.disable, name).not.toBe(true);
    }
  });

  test('the nightly compact runs the image of powersync, with the storage only', () => {
    const [service, compact] = [services.powersync, services['powersync-compact']];
    expect(compact?.image).toBe(service?.image);
    // The same settings, so the same storage and streams.
    for (const key of ['POWERSYNC_CONFIG_B64', 'POWERSYNC_SYNC_CONFIG_B64', 'PS_STORAGE_URI']) {
      expect(compact?.environment?.[key], key).toBe(service?.environment?.[key]);
    }
    // Neither the replication role nor the admin token.
    const given = JSON.stringify(compact?.environment);
    expect(given).not.toContain('powersync_repl');
    expect(given).not.toContain(service?.environment?.PS_ADMIN_TOKEN ?? 'no token');
    expect(compact?.healthcheck).toBeUndefined();
  });

  test('the WhatsApp bridge stays off unless its profile is chosen', () => {
    expect(services['whatsapp-bridge']?.profiles).toEqual(['bridge']);
    for (const [name, s] of Object.entries(services)) {
      if (name !== 'whatsapp-bridge') expect(s.profiles, name).toBeUndefined();
    }
  });

  test('every service is on the internal network only, and egress-proxy also on the one with a route out', () => {
    for (const [name, s] of Object.entries(services)) {
      if (SANDBOXES.includes(name)) continue;
      expect(Object.keys(s.networks ?? {}), name).toEqual(
        name === 'egress-proxy' ? ['backend', 'egress'] : ['backend'],
      );
    }
  });

  test('[F0.6-AC10] the sandboxes have no network, no secret and only the spool of their lane', () => {
    for (const lane of ['short', 'long'] as const) {
      const sandbox = services[lane === 'short' ? 'sandbox' : 'sandbox-long'];
      expect(sandbox?.network_mode, lane).toBe('none');
      expect(sandbox?.networks, lane).toBeUndefined();
      expect(sandbox?.image, lane).toMatch(/^ghcr\.io\/toctive-com\/dawwen-sandbox:/);
      expect(sandbox?.environment, lane).toEqual({ SANDBOX_LANE: lane });
      const volumes = sandbox?.volumes ?? [];
      expect(
        volumes.map(({ type, target }) => ({ type, target })),
        lane,
      ).toEqual([{ type: 'bind', target: '/spool' }]);
      expect(volumes[0]?.source, lane).toMatch(new RegExp(`/media-spool/${lane}$`));
      expect(sandbox?.read_only, lane).toBe(true);
      expect(sandbox?.pids_limit, lane).toBe(128);
      expect(sandbox?.cpus, lane).toBeGreaterThan(0);
      expect(sandbox?.tmpfs, lane).toContainEqual(expect.stringMatching(/^\/work:size=/));
      expect(sandbox?.healthcheck?.test, lane).toEqual([
        'CMD',
        '/nodejs/bin/node',
        'dist/health.js',
      ]);
    }
    // The sandbox's own user in the worker's group: it reads in/ and cannot change it (docs/sandbox.md).
    for (const name of SANDBOXES) {
      expect(services[name]?.user, name).toBe(`${SANDBOX_UID}:${SPOOL_GID}`);
      expect(services[name]?.tmpfs, name).toContainEqual(
        expect.stringContaining(`uid=${SANDBOX_UID},gid=${SPOOL_GID},mode=0700`),
      );
    }
    expect(services.worker?.user).toBe(`${SPOOL_UID}:${SPOOL_GID}`);
    expect(SANDBOX_UID).not.toBe(SPOOL_UID);
    // The worker reaches both spools, and nothing else of the sandboxes.
    expect(services.worker?.volumes?.map(({ source, target }) => [source, target])).toEqual([
      [expect.stringMatching(/\/media-spool\/short$/), '/spool/short'],
      [expect.stringMatching(/\/media-spool\/long$/), '/spool/long'],
    ]);
  });

  test('api and worker send their requests through egress-proxy', () => {
    for (const name of ['api', 'worker']) {
      expect(services[name]?.environment, name).toMatchObject({
        NODE_USE_ENV_PROXY: '1',
        HTTPS_PROXY: 'http://egress-proxy:3128',
      });
    }
  });
});

test('production has the limits, weights and OOM scores of 02-architecture §8.1.1', () => {
  const table = {
    postgres: [2560, 2048, 2048, -500],
    powersync: [512, 410, 1536, -200],
    'powersync-compact': [512, 256, 256, 300],
    api: [512, 410, 1536, -200],
    worker: [768, 384, 512, 300],
    sandbox: [512, 256, 512, 300],
    'sandbox-long': [768, 384, 128, 300],
    web: [64, 32, 256, 0],
    objectstore: [384, 192, 512, -100],
    'whatsapp-bridge': [256, 128, 256, 600],
    migrate: [256, 128, 512, 0],
    'egress-proxy': [128, 64, 256, 0],
  };
  const actual = Object.fromEntries(
    Object.entries(prod.services).map(([name, s]) => [
      name,
      [(s.mem_limit ?? 0) / MB, (s.mem_reservation ?? 0) / MB, s.cpu_shares, s.oom_score_adj ?? 0],
    ]),
  );
  expect(actual).toEqual(table);
});

test('Postgres runs the settings that fit its memory limit', () => {
  const config = (services: Config['services']) => services.postgres?.command?.at(-1);
  expect(config(prod.services)).toBe('config_file=/etc/postgresql/dawwen/production.conf');
  expect(config(staging.services)).toBe('config_file=/etc/postgresql/dawwen/small.conf');
  expect(config(dev.services)).toBe('config_file=/etc/postgresql/dawwen/small.conf');
  expect(prod.services.postgres?.image).toMatch(
    /^ghcr\.io\/toctive-com\/dawwen-postgres:17-[0-9a-f]{16}$/,
  );
});

test('staging fits 1.75 GB and one CPU, and is the first the kernel stops', () => {
  const services = running(staging);
  const memory = services.reduce((sum, [, s]) => sum + (s.mem_limit ?? 0), 0);
  const cpus = services.reduce((sum, [, s]) => sum + (s.cpus ?? 1), 0);
  expect(memory).toBeLessThanOrEqual(1792 * MB);
  expect(cpus).toBeCloseTo(1, 5);
  for (const [name, s] of Object.entries(staging.services)) {
    expect(s.oom_score_adj, name).toBe(800);
    expect(s.cpus, name).toBeGreaterThan(0);
  }
});

test('development publishes Postgres, PowerSync and the S3 API on this computer only, with data in Docker volumes', () => {
  const published = Object.fromEntries(
    Object.entries(dev.services)
      .filter(([, s]) => s.ports !== undefined)
      .map(([name, s]) => [name, s.ports]),
  );
  const local = (target: number, port: string): unknown =>
    expect.objectContaining({ host_ip: '127.0.0.1', target, published: port });
  expect(published).toEqual({
    postgres: [local(5432, '54329')],
    powersync: [local(8080, '8180')],
    objectstore: [local(3900, '3900')],
  });
  const binds = JSON.stringify(dev).match(/"source":"\/srv\/[^"]*"/g);
  expect(binds).toBeNull();
});

test('in development the worker and each sandbox share one Docker volume per lane, as the users of production', () => {
  const mounts = (name: string) =>
    (dev.services[name]?.volumes ?? []).map(({ type, source, target }) => [type, source, target]);
  expect(mounts('worker')).toEqual([
    ['volume', 'media-spool-short', '/spool/short'],
    ['volume', 'media-spool-long', '/spool/long'],
  ]);
  expect(mounts('sandbox')).toEqual([['volume', 'media-spool-short', '/spool']]);
  expect(mounts('sandbox-long')).toEqual([['volume', 'media-spool-long', '/spool']]);
  // The images, not Compose, give a new volume its owners (infra/docker/Dockerfile, `pnpm images`).
  for (const name of SANDBOXES) {
    expect(dev.services[name]?.user, name).toBe(`${SANDBOX_UID}:${SPOOL_GID}`);
  }
  expect(dev.services.worker?.user).toBe(`${SPOOL_UID}:${SPOOL_GID}`);
});

test('in development PowerSync waits only for Postgres and reads the keys of the API on this computer', () => {
  const powersync = dev.services.powersync;
  expect(Object.keys(powersync?.depends_on ?? {})).toEqual(['postgres']);
  expect(powersync?.environment?.PS_JWKS_URI).toBe(
    'http://host.docker.internal:8080/.well-known/jwks.json',
  );
});

/**
 * The only services of the browser tests that production lacks: `edge` stands in for the proxy of Coolify, and
 * `csp-reports` collects the reports of violations of the security policy (T0.7-28), which production sends nowhere.
 */
const TEST_ONLY_SERVICES = ['edge', 'csp-reports'];

test('the stack of the browser tests runs every service of production from images of this checkout', () => {
  expect(Object.keys(e2e.services).sort()).toEqual(
    [...Object.keys(prod.services), ...TEST_ONLY_SERVICES].sort(),
  );
  for (const name of [
    'api',
    'migrate',
    'worker',
    'sandbox',
    'sandbox-long',
    'web',
    'postgres',
    ...TEST_ONLY_SERVICES,
  ]) {
    expect(e2e.services[name]?.image, name).toMatch(/^dawwen-[a-z]+:e2e$/);
  }
  for (const name of ['api', 'worker']) {
    expect(e2e.services[name]?.environment, name).toMatchObject({
      AI_FAKE: '1',
      ENVIRONMENT: 'development',
    });
  }
  expect(JSON.stringify(e2e).match(/"source":"\/srv\/[^"]*"/g)).toBeNull();
});

test('the stack of the browser tests publishes only `edge`, on this computer, and keeps `backend` closed', () => {
  const published = Object.entries(e2e.services).filter(([, s]) => s.ports !== undefined);
  expect(published.map(([name]) => name)).toEqual(['edge']);
  const local = (port: number): unknown =>
    expect.objectContaining({ host_ip: '127.0.0.1', target: port, published: String(port) });
  // The web app, the API and the PowerSync service.
  expect(e2e.services.edge?.ports).toEqual([local(8090), local(8091), local(8092)]);
  expect(e2e.networks?.backend?.internal).toBe(true);
  for (const [name, s] of Object.entries(e2e.services)) {
    if (name === 'edge' || name === 'egress-proxy') continue;
    if (name === 'sandbox' || name === 'sandbox-long') {
      expect(s.network_mode, name).toBe('none');
      continue;
    }
    expect(Object.keys(s.networks ?? {}), name).toEqual(['backend']);
  }
});

describe.each(['dawwen-prod', 'dawwen-staging'])('the resource %s', (name) => {
  test('is one valid Compose file that leaves every variable to Coolify', () => {
    const secrets = Object.fromEntries(SECRET_VARIABLES.map((key) => [key, `leak-${key}`]));
    const rendered = renderResource(name, secrets);
    for (const value of Object.values(secrets)) expect(rendered.compose).not.toContain(value);
    expect(rendered.compose).toContain('${POSTGRES_PASSWORD:?');

    const file = join(scratch, `${name}.yml`);
    writeFileSync(file, rendered.compose);
    const direct = config(name === 'dawwen-prod' ? FILES.prod : FILES.staging, rendered.env);
    const merged = config([file], rendered.env);
    expect(merged.services).toEqual(direct.services);
  });
});
