// SPDX-License-Identifier: AGPL-3.0-only
// Starts egress-proxy from the production Compose file and calls out from a Node container on `backend`, as `api` and
// `worker` do (02-architecture §8.1.2 item 7). This proves the layout in plain Docker, as in CI. On Coolify a service
// also joins a network with a route out, so there the firewall of the host is what stops the way around the proxy
// (SPIKE-15, docs/ops/host.md). Needs Docker and the internet.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { COMPOSE_DIR, generatedEnv } from './coolify.ts';

const PROJECT = 'dawwen-egress-test';
const NETWORK = `${PROJECT}_backend`;
/** The Node of the api and worker images. */
const NODE =
  'gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661';

const scratch = mkdtempSync(join(tmpdir(), 'dawwen-egress-'));
const envFile = join(scratch, 'generated.env');
const compose = (...args: string[]) =>
  execFileSync(
    'docker',
    [
      ...['compose', '--project-name', PROJECT, '--file', join(COMPOSE_DIR, 'docker-compose.yml')],
      ...['--env-file', join(COMPOSE_DIR, '.env.example'), '--env-file', envFile, ...args],
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

/** What `fetch` of the URL gives in a container on `backend`: the status, or the reason it failed. */
function fetchFrom(url: string, proxy?: string): string {
  const env = proxy ? [`--env=HTTPS_PROXY=${proxy}`, '--env=NODE_USE_ENV_PROXY=1'] : [];
  const script = `fetch(${JSON.stringify(url)}, { signal: AbortSignal.timeout(8000) }).then(
    (response) => console.log(response.status),
    (error) => console.log('failed: ' + (error.cause?.code ?? error.cause?.message ?? error.message)),
  )`;
  return execFileSync(
    'docker',
    [
      'run',
      '--rm',
      `--network=${NETWORK}`,
      '--read-only',
      '--cap-drop=ALL',
      ...env,
      NODE,
      '-e',
      script,
    ],
    { encoding: 'utf8' },
  ).trim();
}

beforeAll(() => {
  writeFileSync(
    envFile,
    Object.entries(generatedEnv())
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  );
  compose('up', '--detach', '--wait', 'egress-proxy');
}, 300_000);

// Removing the stack's containers and volumes can take longer than vitest's default 10 s on a busy CI runner; the reason
// and the value are CONTAINER_STOP_MS of @dawwen/testing, which this root package does not depend on.
afterAll(() => {
  compose('down', '--volumes');
  rmSync(scratch, { recursive: true, force: true });
}, 60_000);

describe('a container on the internal network', { timeout: 60_000 }, () => {
  test('cannot reach the internet directly', () => {
    expect(fetchFrom('https://openrouter.ai/')).toMatch(/^failed/);
  });

  test('reaches a host of the allow-list through port 3128', () => {
    expect(fetchFrom('https://openrouter.ai/', 'http://egress-proxy:3128')).toMatch(/^\d{3}$/);
  });

  test('reaches no other host through port 3128', () => {
    expect(fetchFrom('https://github.com/', 'http://egress-proxy:3128')).toMatch(/^failed/);
  });

  test('reaches public hosts through port 3129, but no private address', () => {
    const open = 'http://egress-proxy:3129';
    expect(fetchFrom('https://github.com/', open)).toMatch(/^\d{3}$/);
    expect(fetchFrom('https://169.254.169.254/latest/meta-data', open)).toMatch(/^failed/);
    expect(fetchFrom('https://10.0.0.1/', open)).toMatch(/^failed/);
    expect(fetchFrom('https://egress-proxy:3129/', open)).toMatch(/^failed/);
    expect(fetchFrom('https://[::]/', open)).toMatch(/^failed/);
    expect(fetchFrom('https://[::1]/', open)).toMatch(/^failed/);
    expect(fetchFrom('https://[64:ff9b::a00:1]/', open)).toMatch(/^failed/);
  });
});
