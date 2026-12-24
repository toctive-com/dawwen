// SPDX-License-Identifier: AGPL-3.0-only
// Builds the image of infra/postgres/image and runs it the way production does: as the postgres user, with a read-only
// root, no capabilities and the settings of production.conf (02-architecture §8.1, §8.1.1, §9.2). Needs Docker.
import { execFileSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { POSTGRES_IMAGE_DIR } from './postgres-image.ts';

const IMAGE = 'dawwen-postgres:integration-test';
const NAME = 'dawwen-postgres-integration';
/** Made-up passwords; dawwen_auth and dawwen_reporting get none, as in production today. */
const PASSWORDS = {
  POSTGRES_PASSWORD: 'superuser-test',
  DB_OWNER_PASSWORD: 'owner-test',
  DB_APP_PASSWORD: 'app-test',
  DB_OPS_PASSWORD: 'ops-test',
  POWERSYNC_DB_PASSWORD: 'repl-test',
  POWERSYNC_STORAGE_DB_PASSWORD: 'storage-test',
};

const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

/** Runs SQL as the superuser through the socket, which is the only way it may connect. */
const sql = (query: string, database = 'dawwen') =>
  docker(
    'exec',
    NAME,
    'psql',
    '--no-psqlrc',
    '--quiet',
    '--tuples-only',
    '--no-align',
    `--dbname=${database}`,
    '--username=postgres',
    `--command=${query}`,
  ).trim();

/** Signs in over TCP like a service does, and returns the output or the error. */
function asRole(role: string, password: string, query: string, database = 'dawwen'): string {
  try {
    return docker(
      ...[
        'exec',
        `--env=PGPASSWORD=${password}`,
        NAME,
        'psql',
        '--no-psqlrc',
        '--quiet',
        '--tuples-only',
        '--no-align',
      ],
      ...['--host=127.0.0.1', `--username=${role}`, `--dbname=${database}`, `--command=${query}`],
    ).trim();
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
}

async function start(config: string, env: Record<string, string>): Promise<void> {
  docker('rm', '--force', NAME);
  const writable = ['/var/run/postgresql', '/var/spool/pgbackrest', '/var/lib/postgresql/data'];
  docker(
    ...[
      'run',
      '--detach',
      `--name=${NAME}`,
      '--network=none',
      '--user=999:999',
      '--read-only',
      '--tmpfs=/tmp',
    ],
    ...['--cap-drop=ALL', '--security-opt=no-new-privileges', '--shm-size=256m'],
    ...writable.map((path) => `--tmpfs=${path}:uid=999,gid=999`),
    ...Object.entries(env).map(([key, value]) => `--env=${key}=${value}`),
    ...[IMAGE, 'postgres', '-c', `config_file=/etc/postgresql/dawwen/${config}`],
  );
  // The entrypoint starts a temporary server for the init scripts first; wait for the real one.
  for (let attempt = 0; ; attempt += 1) {
    if (docker('logs', NAME).includes('PostgreSQL init process complete')) {
      try {
        docker('exec', NAME, 'pg_isready', '--host=127.0.0.1', '--quiet');
        return;
      } catch {
        // not yet
      }
    }
    if (attempt === 120) throw new Error(docker('logs', NAME));
    await setTimeout(500);
  }
}

beforeAll(() => {
  execFileSync('docker', ['build', `--tag=${IMAGE}`, POSTGRES_IMAGE_DIR], { stdio: 'inherit' });
}, 600_000);
// Removing the container can take longer than vitest's default 10 s on a busy CI runner; the reason and the value are
// CONTAINER_STOP_MS of @dawwen/testing, which this root package does not depend on.
afterAll(() => {
  docker('rm', '--force', NAME);
}, 60_000);

// Each test runs a few `docker exec`; on a busy computer that takes longer than the default 5 s.
describe('with the settings of production', { timeout: 30_000 }, () => {
  beforeAll(() => start('production.conf', PASSWORDS), 120_000);

  test('replicates logically, keeps a bounded slot and archives every 5 minutes', () => {
    const expected = {
      wal_level: 'logical',
      max_slot_wal_keep_size: '15GB',
      max_wal_size: '2GB',
      archive_mode: 'on',
      archive_command: '/usr/local/bin/pgbackrest-archive-push %p',
      archive_timeout: '5min',
      max_connections: '70',
      superuser_reserved_connections: '3',
      TimeZone: 'UTC',
    };
    const names = Object.keys(expected).map((name) => `'${name}'`);
    const actual = JSON.parse(
      sql(
        `SELECT json_object_agg(name, current_setting(name)) FROM pg_settings WHERE name IN (${names.join(', ')})`,
      ),
    ) as Record<string, string>;
    expect(actual).toEqual(expected);
  });

  test('is tuned to its limit of 2.5 GB (02-architecture §8.1.1)', () => {
    const memory = ['shared_buffers', 'work_mem', 'maintenance_work_mem', 'autovacuum_work_mem'];
    expect(memory.map((name) => sql(`SHOW ${name}`))).toEqual(['768MB', '16MB', '256MB', '128MB']);
  });

  test('has the extensions of the product', () => {
    expect(sql("SELECT string_agg(extname, ' ' ORDER BY extname) FROM pg_extension")).toBe(
      'citext pg_trgm pgcrypto plpgsql vector',
    );
  });

  test('the roles sign in with the passwords of the container, and one without a password cannot', () => {
    expect(asRole('dawwen_app', PASSWORDS.DB_APP_PASSWORD, 'SELECT current_user')).toBe(
      'dawwen_app',
    );
    expect(asRole('dawwen_owner', PASSWORDS.DB_OWNER_PASSWORD, 'SELECT current_user')).toBe(
      'dawwen_owner',
    );
    expect(asRole('dawwen_app', 'wrong', 'SELECT 1')).toContain('password authentication failed');
    expect(asRole('dawwen_reporting', '', 'SELECT 1')).toMatch(
      /password authentication failed|no password/,
    );
  });

  test('the superuser cannot sign in over the network, even with its password', () => {
    expect(asRole('postgres', PASSWORDS.POSTGRES_PASSWORD, 'SELECT 1')).toContain(
      'pg_hba.conf rejects',
    );
  });

  test('PowerSync has a database of its own that no other role may open', () => {
    expect(sql("SELECT datdba::regrole FROM pg_database WHERE datname = 'powersync_storage'")).toBe(
      'powersync_storage',
    );
    const storage = PASSWORDS.POWERSYNC_STORAGE_DB_PASSWORD;
    expect(asRole('powersync_storage', storage, 'SELECT 1', 'powersync_storage')).toBe('1');
    expect(
      asRole('dawwen_app', PASSWORDS.DB_APP_PASSWORD, 'SELECT 1', 'powersync_storage'),
    ).toContain('permission denied');
  });

  test('[F0.6-AC5] dawwen_app cannot bypass row-level security', () => {
    const owner = (query: string) => asRole('dawwen_owner', PASSWORDS.DB_OWNER_PASSWORD, query);
    owner(`CREATE TABLE notes (tenant_id int NOT NULL, body text);
      ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON notes USING (tenant_id = current_setting('app.tenant_id')::int);
      GRANT SELECT ON notes TO dawwen_app;
      INSERT INTO notes VALUES (1, 'one'), (2, 'two');`);
    const app = (query: string) => asRole('dawwen_app', PASSWORDS.DB_APP_PASSWORD, query);
    expect(app("SET app.tenant_id = '1'; SELECT string_agg(body, ',') FROM notes")).toBe('one');
    expect(app('SET row_security = off; SELECT count(*) FROM notes')).toContain(
      'query would be affected by row-level security policy',
    );
    expect(app('ALTER TABLE notes DISABLE ROW LEVEL SECURITY')).toContain('must be owner');
    expect(sql("SELECT rolbypassrls FROM pg_roles WHERE rolname = 'dawwen_app'")).toBe('f');
  });

  test('dawwen-roles sets a new password and leaves the roles as they are', () => {
    docker('exec', '--env=DB_APP_PASSWORD=rotated-test', NAME, 'dawwen-roles');
    expect(asRole('dawwen_app', 'rotated-test', 'SELECT current_user')).toBe('dawwen_app');
    expect(asRole('dawwen_app', PASSWORDS.DB_APP_PASSWORD, 'SELECT 1')).toContain(
      'password authentication failed',
    );
    expect(sql("SELECT count(*) FROM pg_roles WHERE rolname ~ '^(dawwen|powersync)_'")).toBe('9');
    expect(
      sql(
        "SELECT string_agg(rolname, ' ') FROM pg_roles WHERE rolbypassrls AND rolname <> 'postgres'",
      ),
    ).toBe('dawwen_reporting_owner');
  });

  test('without a backup repository a WAL segment counts as archived, so pg_wal does not grow', async () => {
    sql('SELECT pg_switch_wal()');
    for (
      let attempt = 0;
      sql('SELECT archived_count FROM pg_stat_archiver') === '0';
      attempt += 1
    ) {
      if (attempt === 20) break;
      await setTimeout(250);
    }
    expect(sql('SELECT archived_count > 0 AND failed_count = 0 FROM pg_stat_archiver')).toBe('t');
  });
});

describe('with a backup repository', { timeout: 30_000 }, () => {
  beforeAll(
    () =>
      start('small.conf', {
        ...PASSWORDS,
        // A directory of the container stands in for B2 (T0.6-06).
        PGBACKREST_REPO1_TYPE: 'posix',
        PGBACKREST_REPO1_PATH: '/tmp/repository',
      }),
    120_000,
  );

  test('staging and development use the small settings', () => {
    expect(sql('SHOW shared_buffers')).toBe('128MB');
    expect(sql('SHOW wal_level')).toBe('logical');
  });

  test('pgBackRest archives asynchronously through the spool', () => {
    docker('exec', NAME, 'pgbackrest', '--stanza=dawwen', 'stanza-create');
    // Segments written before the stanza existed failed, and Postgres waits a minute before it tries them again.
    docker('exec', NAME, 'pgbackrest', '--stanza=dawwen', '--archive-timeout=150', 'check');
    expect(sql('SELECT last_archived_wal IS NOT NULL FROM pg_stat_archiver')).toBe('t');
    expect(docker('exec', NAME, 'ls', '/var/spool/pgbackrest/archive/dawwen/out')).toMatch(
      /\.ok$/m,
    );
  }, 180_000);
});
