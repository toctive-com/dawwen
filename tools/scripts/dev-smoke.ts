// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm dev:smoke` (F0.1 AC 1): starts `pnpm dev` as a new contributor would, waits until the API, the worker, PowerSync,
// the object store and the web app answer, then signs in as the sample owner in a browser and checks that the seeded
// Arabic workspaces show (apps/mobile/dev-smoke). Everything within 5 minutes of the start of `pnpm dev`. CI runs it
// on a clean runner; locally it needs the ports of `pnpm dev` free, so stop a running `pnpm dev` first.
import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DEV_OBJECT_STORE } from './dev-objectstore.ts';

const ROOT = resolve(import.meta.dirname, '../..');

/** F0.1 AC 1: from `pnpm dev` to the workspace list on the screen. */
export const DEADLINE_MS = 5 * 60_000;

/** The addresses of docs/dev-setup.md. */
export const DEV = {
  api: 'http://localhost:8080/healthz',
  powersync: 'http://localhost:8180/probes/liveness',
  web: 'http://localhost:8081/',
} as const;

/** What the worker writes when its job queue runs (apps/worker/src/boss.module.ts). */
export const WORKER_READY = /Job queue started/;

/** Where the output of `pnpm dev` goes, also for the browser test that reads the sign-in mail from it. */
export const DEV_LOG = resolve(ROOT, 'apps/mobile/build/dev-smoke/pnpm-dev.log');

const sha256 = (data: string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) =>
  createHmac('sha256', key).update(data).digest();

/**
 * Headers of an S3 request with AWS Signature Version 4, path-style and without a signed body. Enough for the check
 * here; the API gets a real S3 client with the uploads of F1.2.
 */
export function signS3(
  method: string,
  url: URL,
  {
    accessKeyId,
    secretAccessKey,
    region,
  }: { accessKeyId: string; secretAccessKey: string; region: string },
  now: Date,
): Record<string, string> {
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const headers = {
    host: url.host,
    'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
    'x-amz-date': amzDate,
  };
  const signed = Object.keys(headers).join(';');
  const canonical = [
    method,
    url.pathname
      .split('/')
      .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
      .join('/'),
    '',
    ...Object.entries(headers).map(([name, value]) => `${name}:${value}`),
    '',
    signed,
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  let key: Buffer = hmac(`AWS4${secretAccessKey}`, day);
  for (const part of [region, 's3', 'aws4_request']) key = hmac(key, part);
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return {
    'x-amz-content-sha256': headers['x-amz-content-sha256'],
    'x-amz-date': amzDate,
    authorization:
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, ` +
      `SignedHeaders=${signed}, Signature=${signature}`,
  };
}

/** Writes, reads and deletes an object with the key of development: the bucket, the key and its rights all work. */
export async function objectStoreRoundTrip(
  endpoint: string = DEV_OBJECT_STORE.endpoint,
): Promise<void> {
  const store = DEV_OBJECT_STORE;
  const url = new URL(`${endpoint}/${store.bucket}/dev-smoke/${String(Date.now())}.txt`);
  const body = 'دوّن';
  const call = (method: string, init: RequestInit = {}) =>
    fetch(url, { ...init, method, headers: signS3(method, url, store, new Date()) });
  const put = await call('PUT', { body });
  if (!put.ok) throw new Error(`PUT ${String(put.status)}: ${await put.text()}`);
  const got = await call('GET');
  if ((await got.text()) !== body) throw new Error(`GET ${String(got.status)} gave another body`);
  const deleted = await call('DELETE');
  if (!deleted.ok) throw new Error(`DELETE ${String(deleted.status)}`);
}

async function answers(url: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
}

/** Tries `check` every second until it passes, or fails with its last error at `deadline`. */
async function waitFor(
  name: string,
  check: () => Promise<void>,
  deadline: number,
  started: number,
): Promise<void> {
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      await check();
      console.log(`✓ ${name} after ${String(Math.round((Date.now() - started) / 1000))} s`);
      return;
    } catch (error) {
      last = error;
      await sleep(1_000);
    }
  }
  throw new Error(`${name} did not answer within ${String(DEADLINE_MS / 60_000)} min`, {
    cause: last,
  });
}

/** Stops `pnpm dev` and everything it started (turbo, Nest, Expo): they share its process group. */
async function stop(child: ChildProcess): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null) return;
  const group = -child.pid;
  try {
    process.kill(group, 'SIGINT');
  } catch {
    return;
  }
  for (let waited = 0; waited < 20 && child.exitCode === null; waited += 1) await sleep(500);
  try {
    process.kill(group, 'SIGKILL');
  } catch {
    // Gone already.
  }
}

async function main(): Promise<void> {
  mkdirSync(dirname(DEV_LOG), { recursive: true });
  const log = createWriteStream(DEV_LOG);
  const started = Date.now();
  const deadline = started + DEADLINE_MS;
  console.log(`Starting pnpm dev; its output is in ${DEV_LOG}`);
  // Its own process group, so that `stop` reaches every process below it. CI=1 keeps Expo from asking questions.
  // On GitHub Actions turbo groups each task's output and prints it only when the task ends, which a dev server never
  // does: the worker's line would never reach the log. Streaming prints every line as it comes.
  const dev = spawn('pnpm', ['dev'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CI: '1', TURBO_LOG_ORDER: 'stream' },
  });
  dev.stdout.pipe(log);
  dev.stderr.pipe(log);
  const exited = new Promise<never>((_, reject) => {
    dev.on('exit', (code) => reject(new Error(`pnpm dev ended with ${String(code)}`)));
  });
  // Also when `stop` ends it below, after every check was done.
  exited.catch(() => undefined);
  // A check that never passes ends at the deadline; `pnpm dev` that ends ends it sooner.
  const until = <T>(promise: Promise<T>): Promise<T> => Promise.race([promise, exited]);
  let failed = true;
  try {
    await until(
      Promise.all([
        waitFor('API /healthz', () => answers(DEV.api), deadline, started),
        waitFor('PowerSync', () => answers(DEV.powersync), deadline, started),
        waitFor('object store', () => objectStoreRoundTrip(), deadline, started),
        waitFor('web app', () => answers(DEV.web), deadline, started),
        waitFor(
          'worker',
          () =>
            WORKER_READY.test(readFileSync(DEV_LOG, 'utf8'))
              ? Promise.resolve()
              : Promise.reject(new Error('not yet')),
          deadline,
          started,
        ),
      ]).then(() => undefined),
    );
    // The browser gets what is left of the 5 minutes. Not spawnSync: it would stop this process from copying the output
    // of `pnpm dev` into DEV_LOG, where the test reads the sign-in code that the API prints.
    const browser = spawn(
      'pnpm',
      ['--filter', '@dawwen/mobile', 'exec', 'playwright', 'test', '--config', 'dev-smoke'],
      {
        cwd: ROOT,
        stdio: 'inherit',
        env: { ...process.env, DEV_LOG, DEV_SMOKE_DEADLINE: String(deadline) },
      },
    );
    const status = await until(
      new Promise<number | null>((done, fail) => {
        browser.on('error', fail);
        browser.on('exit', done);
      }),
    ).finally(() => {
      if (browser.exitCode === null) browser.kill();
    });
    if (status !== 0) throw new Error('The browser did not show the seeded workspaces');
    const seconds = Math.round((Date.now() - started) / 1000);
    if (Date.now() > deadline) throw new Error(`Took ${String(seconds)} s, more than 5 min`);
    console.log(`✓ pnpm dev showed the seeded workspaces after ${String(seconds)} s`);
    failed = false;
  } finally {
    await stop(dev);
    log.end();
    if (failed) {
      const lines = readFileSync(DEV_LOG, 'utf8').split('\n');
      console.error(`The last lines of pnpm dev:\n${lines.slice(-80).join('\n')}`);
    }
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
