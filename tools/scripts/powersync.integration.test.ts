// SPDX-License-Identifier: AGPL-3.0-only
// Runs `postgres`, `powersync` and `powersync-compact` of infra/compose with the settings of infra/powersync, as `pnpm
// dev` does (T0.5-05, 02-architecture §3.3, SPIKE-02): a device token with `aud=powersync` opens a sync stream through
// the JWKS, one with `aud=api` does not, the usage reports stay off, the pools stay inside the connection budget, and
// `compact` removes the text that a change left in the storage. The test plays the API: it serves a JWKS on this
// computer and signs the tokens itself. Needs Docker; its ports are chosen by Docker, so `pnpm dev` may run meanwhile.
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { migrate, seed } from '@dawwen/db';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { CONNECTIONS_LABEL } from './compose-lint.ts';
import { COMPOSE_DIR, generatedEnv } from './coolify.ts';

const PROJECT = 'dawwen-powersync-test';
/** The tenant and the owner of `seed()`. */
const TENANT = '01900000-0000-7000-9000-000000000001';
const OWNER = '01900000-0000-7000-9000-000000000002';
const OTHER_TENANT = randomUUID();
const KID = 'test-key';
const ENTRY = ['service/lib/entry.js', '--rust-addon', 'rust/open_edition_js_entrypoint.node'];

const scratch = mkdtempSync(join(tmpdir(), 'dawwen-powersync-'));
const envFile = join(scratch, 'generated.env');
const overlay = join(scratch, 'compose.test.yml');

function compose(...args: string[]): string {
  try {
    return execFileSync(
      'docker',
      [
        ...['compose', '--project-name', PROJECT, '--env-file', join(COMPOSE_DIR, '.env.example')],
        ...['--env-file', envFile, '--file', join(COMPOSE_DIR, 'docker-compose.yml')],
        ...['--file', join(COMPOSE_DIR, 'compose.dev.yml'), '--file', overlay, ...args],
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    // The output of the container says why, not the command line.
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    throw new Error(
      `docker compose ${args.join(' ')} failed:\n${stdout.slice(-3000)}\n${stderr.slice(-3000)}`,
      { cause: error },
    );
  }
}

/** The address on this computer of a port of a service. */
const portOf = (service: string, port: number) =>
  compose('port', service, String(port))
    .trim()
    .replace(/^0\.0\.0\.0:/, '127.0.0.1:');

/** Runs SQL as the superuser, through the socket of the container. */
const superuser = (query: string, database = 'dawwen') =>
  compose(
    ...['exec', '-T', 'postgres', 'psql', '--no-psqlrc', '--quiet', '--tuples-only', '--no-align'],
    ...['--username=postgres', `--dbname=${database}`, `--command=${query}`],
  ).trim();

// The keys of the API: PowerSync reads the public one from the JWKS below.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = {
  keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }],
};
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A token like those of the API (02 §4.2), for one audience. */
function token(aud: string, tenant = TENANT): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    sub: OWNER,
    tenant_id: tenant,
    device_id: randomUUID(),
    aud,
    iat: now,
    exp: now + 600,
  };
  const body = `${part({ alg: 'RS256', kid: KID, typ: 'JWT' })}.${part(claims)}`;
  return `${body}.${sign('sha256', Buffer.from(body), privateKey).toString('base64url')}`;
}

interface StreamLine {
  checkpoint?: { buckets: { bucket: string; count: number }[] };
  data?: { data: { op: string; object_type?: string; data?: string }[] };
  checkpoint_complete?: unknown;
}

let powersync = '';
let server: Server;
let owner: pg.Client;

/** Opens a sync stream like a device and reads it up to the first complete checkpoint. */
async function stream(jwt: string): Promise<{ status: number; lines: StreamLine[]; body: string }> {
  const response = await fetch(`http://${powersync}/sync/stream`, {
    method: 'POST',
    headers: { authorization: `Token ${jwt}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      buckets: [],
      include_checksum: true,
      raw_data: true,
      client_id: randomUUID(),
      streams: { include_defaults: true, subscriptions: [] },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  let body = '';
  const reader = response.body?.getReader();
  for (;;) {
    const chunk = await reader?.read();
    if (!chunk || chunk.done) break;
    body += Buffer.from(chunk.value).toString('utf8');
    if (body.includes('"checkpoint_complete"') || response.status !== 200) break;
  }
  await reader?.cancel();
  const lines =
    response.status === 200
      ? body
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as StreamLine)
      : [];
  return { status: response.status, lines, body };
}

/** The names of the workspaces in a stream; compacted history arrives as operations without a row. */
const workspaceNames = (lines: StreamLine[]) =>
  lines
    .flatMap(({ data }) => data?.data ?? [])
    .filter(({ op, object_type }) => op === 'PUT' && object_type === 'workspaces')
    .map(({ data }) => (JSON.parse(data ?? '{}') as { name: string }).name);

/** The limits of `powersync-compact` in staging, the smallest it runs with. */
function stagingCompact(): { mem_limit: string; mem_reservation: string } {
  const staging = parse(readFileSync(join(COMPOSE_DIR, 'compose.staging.yml'), 'utf8')) as {
    services: Record<string, { mem_limit: string; mem_reservation: string }>;
  };
  const limits = staging.services['powersync-compact'];
  if (!limits) throw new Error('compose.staging.yml has no powersync-compact');
  return limits;
}

/** The services of the Compose files as this test runs them. */
const configured = () =>
  (
    JSON.parse(compose('config', '--format', 'json')) as {
      services: Record<
        string,
        { labels?: Record<string, string>; entrypoint?: string[] } | undefined
      >;
    }
  ).services;

async function waitFor<T>(what: string, probe: () => Promise<T | undefined> | T | undefined) {
  const until = Date.now() + 60_000;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await sleep(500);
  }
}

beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(request.url === '/.well-known/jwks.json' ? JSON.stringify(jwks) : '{}');
  });
  // On every interface: PowerSync reaches it through the gateway of Docker's network.
  await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
  const { port } = server.address() as AddressInfo;

  writeFileSync(
    envFile,
    Object.entries(generatedEnv())
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  );
  // Ports that Docker picks, an image name of its own, the JWKS of this test, and the smallest memory that `compact` gets
  // anywhere: that of staging.
  const { mem_limit, mem_reservation } = stagingCompact();
  writeFileSync(
    overlay,
    `services:
  postgres:
    image: dawwen-postgres:powersync-test
    ports: !override ['127.0.0.1::5432']
  powersync:
    ports: !override ['127.0.0.1::8080']
    environment:
      PS_JWKS_URI: http://host.docker.internal:${port}/.well-known/jwks.json
  powersync-compact:
    mem_limit: ${mem_limit}
    mem_reservation: ${mem_reservation}
`,
  );
  compose('up', '--detach', '--wait', 'postgres');
  const database = `postgres://dawwen_owner:dawwen_owner@${portOf('postgres', 5432)}/dawwen`;
  await migrate(database);
  await seed(database);
  owner = new pg.Client({ connectionString: database });
  await owner.connect();
  // A second tenant, whose rows must not reach the first one's devices.
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'مستأجر تاني')`, [OTHER_TENANT]);
  await owner.query(
    `INSERT INTO workspaces (id, tenant_id, name, name_norm, kind, sort_key, created_by)
     VALUES ($1, $2, 'ورشة النجارة', 'ورشه النجاره', 'business', 'a0', '{"kind":"system"}')`,
    [randomUUID(), OTHER_TENANT],
  );
  // Without its dependencies: Compose would build the image of Postgres again, and on some machines (CI) start a new
  // container from it, which ends every connection and the log of the old one.
  compose('up', '--detach', '--wait', '--no-deps', 'powersync');
  powersync = portOf('powersync', 8080);
}, 600_000);

afterAll(async () => {
  await owner?.end();
  server?.close();
  try {
    compose('down', '--volumes', '--timeout', '5');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 120_000);

describe('PowerSync in Compose', { timeout: 120_000 }, () => {
  test('a token with aud=powersync syncs the rows of its own tenant only', async () => {
    const names = await waitFor('the copy of the workspaces', async () => {
      const { status, lines } = await stream(token('powersync'));
      // PowerSync can answer 500 for a moment while it starts: keep waiting.
      if (status >= 500) return undefined;
      expect(status).toBe(200);
      const found = workspaceNames(lines);
      return found.length > 0 ? found : undefined;
    });
    expect(names).toContain('مطعم زايد');
    expect(names).not.toContain('ورشة النجارة');
    // The other tenant gets its own row, and none of the first.
    expect(workspaceNames((await stream(token('powersync', OTHER_TENANT))).lines)).toEqual([
      'ورشة النجارة',
    ]);
  });

  test('a token for the API, or signed by another key, is refused', async () => {
    const api = await stream(token('api'));
    expect(api.status).toBe(401);
    expect(api.body).toContain('aud');
    const [header, claims] = token('powersync').split('.');
    const forged = `${header}.${claims}.${Buffer.from('not a signature').toString('base64url')}`;
    expect((await stream(forged)).status).toBe(401);
  });

  test('the usage reports to the vendor are off', () => {
    expect(compose('logs', 'powersync')).toContain('Anonymous telemetry is currently: disabled');
  });

  test('its connections stay inside what the budget counts for it', async () => {
    await stream(token('powersync'));
    const count = (role: string) =>
      Number(superuser(`SELECT count(*) FROM pg_stat_activity WHERE usename = '${role}'`));
    const declared = configured().powersync?.labels?.[CONNECTIONS_LABEL];
    // SPIKE-02 measured up to 5 to the source and 11 to the storage with these pools.
    expect(count('powersync_repl')).toBeLessThanOrEqual(5);
    expect(count('powersync_storage')).toBeLessThanOrEqual(11);
    expect(Number(declared)).toBe(16);
  });

  test('compact removes the text that a change left in the storage', async () => {
    const old = 'اسم قديم للمطعم';
    const storage = (query: string) => superuser(query, 'powersync_storage');
    const inStorage = () =>
      Number(storage(`SELECT count(*) FROM powersync.bucket_data WHERE data LIKE '%${old}%'`));
    const id = '01900000-0000-7000-9000-000000000011';
    await owner.query(`UPDATE workspaces SET name = $1 WHERE id = $2`, [old, id]);
    await waitFor('the old name in the storage', () => (inStorage() > 0 ? true : undefined));
    await owner.query(`UPDATE workspaces SET name = 'مطعم زايد' WHERE id = $1`, [id]);
    await waitFor('the new name after it', () =>
      storage(
        `SELECT max(op_id) FILTER (WHERE data LIKE '%مطعم زايد%')
              > max(op_id) FILTER (WHERE data LIKE '%${old}%')
           FROM powersync.bucket_data`,
      ) === 't'
        ? true
        : undefined,
    );
    expect(inStorage()).toBeGreaterThan(0);

    // The container of the nightly run, with its user, read-only root and the memory of staging, run now.
    compose(
      'run',
      '--rm',
      '--no-deps',
      '--entrypoint',
      'node',
      'powersync-compact',
      ...ENTRY,
      'compact',
    );
    expect(inStorage()).toBe(0);
    // Devices still get the row.
    expect(workspaceNames((await stream(token('powersync'))).lines)).toContain('مطعم زايد');
  });

  test('compact opens no more connections than the budget counts for it', async () => {
    // Alone, so every connection of powersync_storage is its own; the log of Postgres sees the short ones too.
    compose('stop', 'powersync');
    superuser('ALTER SYSTEM SET log_connections = on');
    superuser('SELECT pg_reload_conf()');
    const since = new Date().toISOString();
    let log: string;
    try {
      compose(
        ...['run', '--rm', '--no-deps', '--entrypoint', 'node', 'powersync-compact'],
        ...[...ENTRY, 'compact'],
      );
      await sleep(1000);
      log = compose('logs', '--no-log-prefix', '--since', since, 'postgres');
    } finally {
      superuser('ALTER SYSTEM RESET log_connections');
      superuser('SELECT pg_reload_conf()');
      compose('up', '--detach', '--wait', '--no-deps', 'powersync');
    }
    let open = 0;
    let peak = 0;
    for (const line of log.split('\n')) {
      if (!line.includes('powersync_storage@powersync_storage')) continue;
      if (line.includes('connection authorized')) peak = Math.max(peak, (open += 1));
      if (line.includes('disconnection:')) open -= 1;
    }
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(
      Number(configured()['powersync-compact']?.labels?.[CONNECTIONS_LABEL]),
    );
  });

  test('the nightly container waits for its hour and stops at once when asked', async () => {
    compose('up', '--detach', '--no-deps', 'powersync-compact');
    await sleep(5000);
    const id = compose('ps', '--quiet', 'powersync-compact').trim();
    const inspect = (format: string) =>
      execFileSync('docker', ['inspect', '--format', format, id], { encoding: 'utf8' }).trim();
    // A scheduler that failed would have been started again.
    expect(inspect('{{.State.Status}} {{.RestartCount}}')).toBe('running 0');
    expect(compose('logs', 'powersync-compact')).not.toMatch(/error|not found|syntax/i);
    const started = Date.now();
    compose('stop', '--timeout', '20', 'powersync-compact');
    // As PID 1, a shell without a trap would ignore SIGTERM and be killed after the timeout.
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(inspect('{{.State.ExitCode}}')).toBe('0');
  });
});

test.each([
  ['in winter, 04:00 in Cairo', '2026-12-24T02:00:00Z', 1800],
  ['in summer time, 04:00 in Cairo', '2026-07-01T01:00:00Z', 1800],
  ['just after the run', '2026-12-24T02:30:01Z', 86_399],
  ['at the moment of the run', '2026-12-24T02:30:00Z', 0],
])('the nightly container counts the seconds to 04:30 in Cairo: %s', (_, now, seconds) => {
  // The JavaScript that the shell of powersync-compact gives to `node -e`.
  const script = configured()['powersync-compact']?.entrypoint?.at(-1) ?? '';
  const code = /^ *left='(.*)'$/m.exec(script)?.[1];
  expect(code).toBeDefined();
  // Run by Node like in the container, with a clock that stands still.
  const clock = `const Real = Date; globalThis.Date = class extends Real { constructor() { super(${JSON.stringify(now)}); } };`;
  const printed = execFileSync(process.execPath, ['-e', `${clock}\n${code ?? ''}`], {
    encoding: 'utf8',
  });
  expect(Number(printed.trim())).toBe(seconds);
});
