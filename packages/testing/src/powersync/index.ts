// SPDX-License-Identifier: AGPL-3.0-only
// Needs Docker. Postgres and PowerSync of infra/compose, as `pnpm dev` runs them, for tests that sync a device against the
// API that the test runs itself on this computer. Ports are chosen by Docker, so `pnpm dev` may run meanwhile.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../../..');
const COMPOSE_DIR = join(ROOT, 'infra/compose');
const base64 = (path: string) => readFileSync(join(ROOT, path)).toString('base64');

export interface PowerSyncStack {
  /** `dawwen_owner`: migrations and setting up. */
  ownerUrl: string;
  /** `dawwen_app`, like the API. */
  appUrl: string;
  /** `dawwen_auth`, like the sign-in module. */
  authUrl: string;
  /** Where a device reaches PowerSync, such as `http://127.0.0.1:49153`. */
  powerSyncUrl: string;
  /** Runs `docker compose` on the stack, such as `logs powersync`. */
  compose: (...args: string[]) => string;
  /** Starts PowerSync, after the test migrated the database. */
  startPowerSync: () => void;
  stop: () => void;
}

/**
 * Starts Postgres with the roles and passwords of `.env.example`. PowerSync reads the keys of tokens from `jwksPort` on this
 * computer, where the test serves `/.well-known/jwks.json`. Migrate, then call `startPowerSync()`.
 */
export function startPowerSyncStack({
  project,
  jwksPort,
}: {
  /** The name of the Compose project, different for every test file. */
  project: string;
  jwksPort: number;
}): PowerSyncStack {
  const scratch = mkdtempSync(join(tmpdir(), `${project}-`));
  const envFile = join(scratch, 'generated.env');
  const overlay = join(scratch, 'compose.test.yml');
  writeFileSync(
    envFile,
    `POWERSYNC_CONFIG_B64=${base64('infra/powersync/service.yaml')}\nPOWERSYNC_SYNC_CONFIG_B64=${base64('infra/powersync/sync.yaml')}\n`,
  );
  writeFileSync(
    overlay,
    `services:
  postgres:
    image: dawwen-postgres:${project}
    ports: !override ['127.0.0.1::5432']
  powersync:
    ports: !override ['127.0.0.1::8080']
    environment:
      PS_JWKS_URI: http://host.docker.internal:${jwksPort}/.well-known/jwks.json
`,
  );
  const compose = (...args: string[]): string => {
    try {
      return execFileSync(
        'docker',
        [
          ...[
            'compose',
            '--project-name',
            project,
            '--env-file',
            join(COMPOSE_DIR, '.env.example'),
          ],
          ...['--env-file', envFile, '--file', join(COMPOSE_DIR, 'docker-compose.yml')],
          ...['--file', join(COMPOSE_DIR, 'compose.dev.yml'), '--file', overlay, ...args],
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
      );
    } catch (error) {
      const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
      throw new Error(
        `docker compose ${args.join(' ')} failed:\n${stdout.slice(-3000)}\n${stderr.slice(-3000)}`,
        { cause: error },
      );
    }
  };
  const address = (service: string, port: number) =>
    compose('port', service, String(port))
      .trim()
      .replace(/^0\.0\.0\.0:/, '127.0.0.1:');
  const stop = () => {
    try {
      compose('down', '--volumes', '--timeout', '5');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  };
  try {
    compose('up', '--detach', '--wait', 'postgres');
  } catch (error) {
    stop();
    throw error;
  }
  const postgres = address('postgres', 5432);
  const url = (role: string) => `postgres://${role}:${role}@${postgres}/dawwen`;
  const stack: PowerSyncStack = {
    ownerUrl: url('dawwen_owner'),
    appUrl: url('dawwen_app'),
    authUrl: url('dawwen_auth'),
    powerSyncUrl: '',
    compose,
    startPowerSync: () => {
      // Without its dependencies, or Compose builds Postgres again (see tools/scripts/powersync.integration.test.ts).
      compose('up', '--detach', '--wait', '--no-deps', 'powersync');
      stack.powerSyncUrl = `http://${address('powersync', 8080)}`;
    },
    stop,
  };
  return stack;
}
