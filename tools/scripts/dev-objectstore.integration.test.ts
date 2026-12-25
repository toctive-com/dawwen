// SPDX-License-Identifier: AGPL-3.0-only
// The setup of the development object store on a real Garage, with the image and the settings of docker-compose.yml:
// a fresh store gets its layout, bucket and key; a second run changes nothing; the key then writes and reads through
// the S3 API, as `pnpm dev:smoke` does. Needs Docker.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { parse } from 'yaml';
import { COMPOSE_DIR } from './coolify.ts';
import { DEV_OBJECT_STORE, type Garage, setUpObjectStore } from './dev-objectstore.ts';
import { objectStoreRoundTrip } from './dev-smoke.ts';

const NAME = `dawwen-objectstore-test-${String(process.pid)}`;
const compose = parse(readFileSync(join(COMPOSE_DIR, 'docker-compose.yml'), 'utf8')) as {
  services: { objectstore: { image: string } };
  configs: { garage: { content: string } };
};
const scratch = mkdtempSync(join(tmpdir(), 'dawwen-garage-'));
let endpoint = '';

const garage: Garage = (args) => {
  const { status, stdout, stderr } = spawnSync('docker', ['exec', NAME, '/garage', ...args], {
    encoding: 'utf8',
  });
  return { status: status ?? 1, stdout, stderr };
};

beforeAll(async () => {
  const config = join(scratch, 'garage.toml');
  writeFileSync(config, compose.configs.garage.content);
  execFileSync('docker', [
    ...['run', '--detach', '--name', NAME, '--publish', '127.0.0.1::3900'],
    // The public values of infra/compose/.env.example.
    ...[
      '--env',
      `GARAGE_RPC_SECRET=${'0'.repeat(64)}`,
      '--env',
      'GARAGE_ADMIN_TOKEN=dev-garage-admin',
    ],
    ...['--volume', `${config}:/etc/garage.toml:ro`, compose.services.objectstore.image],
  ]);
  const port = execFileSync('docker', ['port', NAME, '3900/tcp'], { encoding: 'utf8' })
    .trim()
    .split(':')
    .at(-1);
  endpoint = `http://127.0.0.1:${String(port)}`;
  // Ready once the node answers its own command line.
  for (let attempt = 0; garage(['status']).status !== 0; attempt += 1) {
    if (attempt > 60) throw new Error('Garage did not start');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}, 120_000);

afterAll(() => {
  spawnSync('docker', ['rm', '--force', '--volumes', NAME]);
  rmSync(scratch, { recursive: true });
});

test('a fresh store gets its layout, bucket and key once; the key then writes and reads', async () => {
  expect(setUpObjectStore(garage)).toEqual(['layout', 'bucket', 'key', 'access']);
  expect(setUpObjectStore(garage)).toEqual([]);
  const bucket = garage(['bucket', 'info', DEV_OBJECT_STORE.bucket]).stdout;
  expect(bucket).toMatch(new RegExp(`RWO\\s+${DEV_OBJECT_STORE.accessKeyId}`));
  await expect(objectStoreRoundTrip(endpoint)).resolves.toBeUndefined();
}, 60_000);

test('a request without a signature is refused', async () => {
  const url = `${endpoint}/${DEV_OBJECT_STORE.bucket}/x.txt`;
  const response = await fetch(url, { method: 'GET' });
  expect(response.status).toBe(403);
});
