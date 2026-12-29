// SPDX-License-Identifier: AGPL-3.0-only
// The buckets of the chaos stack in its one Garage, and plain S3 calls to them from inside the stack (nothing of the
// stack is published). Every key here is a public throwaway, like those of .env.example; compose.chaos.yml repeats
// the backup one for pgBackRest.
import { setUpObjectStore, type Garage, type GarageBucket } from '../dev-objectstore.ts';
import { signS3 } from '../dev-smoke.ts';
import { FETCH_TIMEOUT_MS, PROBE_TIMEOUT_MS } from './probes.ts';
import type { CommandResult, Stack } from './stack.ts';

const NODE = { capacity: '1G', zone: 'chaos' } as const;

/** The bucket of the app, as `S3_BUCKET` would name it. */
export const APP_BUCKET: GarageBucket = {
  bucket: 'dawwen-chaos',
  accessKeyId: 'GK00000000000000000000c4a1',
  secretAccessKey: 'c4a1'.repeat(16),
  keyName: 'dawwen-chaos',
  ...NODE,
};

/** The stand-in of the Backblaze B2 bucket of pgBackRest (PGBACKREST_REPO1_* of compose.chaos.yml). */
export const BACKUP_BUCKET: GarageBucket = {
  bucket: 'dawwen-chaos-b2',
  accessKeyId: 'GK00000000000000000000c4a0',
  secretAccessKey: 'c4a0'.repeat(16),
  keyName: 'dawwen-chaos-b2',
  ...NODE,
};

const REGION = 'garage';
/** The S3 API of `objectstore` on the backend network. */
const ENDPOINT = 'http://objectstore:3900';

export const garageOf =
  (stack: Stack): Garage =>
  (args) =>
    stack.tryCompose(['exec', '-T', 'objectstore', '/garage', ...args]);

/** Both buckets and keys as a run expects them; also what a scenario that broke them leaves behind is mended. */
export function prepareBuckets(stack: Stack): void {
  const garage = garageOf(stack);
  setUpObjectStore(garage, APP_BUCKET);
  setUpObjectStore(garage, BACKUP_BUCKET);
  // The archive scenario lets the backup key expire.
  const unexpire = ['key', 'set', '--never-expires', BACKUP_BUCKET.accessKeyId];
  const result = garage(unexpire);
  if (result.status !== 0)
    throw new Error(`garage ${unexpire.join(' ')} failed: ${result.stderr.trim()}`);
}

/**
 * Why a call to the store got no HTTP answer: `refused` (no such host or connection refused, at once), `timeout` (no
 * answer within FETCH_TIMEOUT_MS), `exec` (the probe itself did not run, so it says nothing about the store).
 */
export type S3Failure = 'refused' | 'timeout' | 'exec';

export interface S3Result {
  /** The HTTP status; 0 without an answer. */
  status: number;
  body: string;
  /** How long the request took inside the container, without `docker exec`. */
  ms: number;
  failure?: S3Failure;
}

/** Reads what the script of `s3` printed; anything else means the probe did not run. */
export function parseS3(result: CommandResult): S3Result {
  const exec: S3Result = { status: 0, body: '', ms: 0, failure: 'exec' };
  if (result.status !== 0 || result.timedOut) return exec;
  try {
    const parsed = JSON.parse(result.stdout.trim()) as {
      status: number;
      body: string;
      ms: number;
      error?: string;
    };
    if (parsed.error === undefined)
      return { status: parsed.status, body: parsed.body, ms: parsed.ms };
    return {
      status: 0,
      body: '',
      ms: parsed.ms,
      failure: parsed.error === 'TimeoutError' ? 'timeout' : 'refused',
    };
  } catch {
    return exec;
  }
}

/** One S3 call from inside the `api` container. */
export function s3(
  stack: Stack,
  method: 'GET' | 'PUT',
  key: string,
  body?: string,
  store: GarageBucket = APP_BUCKET,
): S3Result {
  const url = new URL(`${ENDPOINT}/${store.bucket}/${key}`);
  const headers = signS3(method, url, { ...store, region: REGION }, new Date());
  const script = `
    const start = performance.now();
    const ms = () => Math.round(performance.now() - start);
    fetch(${JSON.stringify(url.href)}, { method: ${JSON.stringify(method)}, headers: ${JSON.stringify(headers)},
      body: ${body === undefined ? 'undefined' : JSON.stringify(body)}, signal: AbortSignal.timeout(${FETCH_TIMEOUT_MS}) })
      .then(async (r) => console.log(JSON.stringify({ status: r.status, body: await r.text(), ms: ms() })),
        (e) => console.log(JSON.stringify({ status: 0, body: '', ms: ms(), error: e.name })));`;
  return parseS3(
    stack.tryExec('api', ['/nodejs/bin/node', '-e', script], { timeoutMs: PROBE_TIMEOUT_MS }),
  );
}
