// SPDX-License-Identifier: AGPL-3.0-only
// The buckets of the chaos stack in its one Garage, and plain S3 calls to them from inside the stack (nothing of the
// stack is published). Every key here is a public throwaway, like those of .env.example; compose.chaos.yml repeats
// the backup one for pgBackRest.
import { setUpObjectStore, type Garage, type GarageBucket } from '../dev-objectstore.ts';
import { signS3 } from '../dev-smoke.ts';
import type { Stack } from './stack.ts';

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

/** One S3 call from inside the `api` container; returns the status, or 0 when the store did not answer. */
export function s3(
  stack: Stack,
  method: 'GET' | 'PUT',
  key: string,
  body?: string,
  store: GarageBucket = APP_BUCKET,
): { status: number; body: string } {
  const url = new URL(`${ENDPOINT}/${store.bucket}/${key}`);
  const headers = signS3(method, url, { ...store, region: REGION }, new Date());
  const script = `
    const timeout = AbortSignal.timeout(5000);
    fetch(${JSON.stringify(url.href)}, { method: ${JSON.stringify(method)}, headers: ${JSON.stringify(headers)},
      body: ${body === undefined ? 'undefined' : JSON.stringify(body)}, signal: timeout })
      .then(async (r) => console.log(JSON.stringify({ status: r.status, body: await r.text() })),
        () => console.log(JSON.stringify({ status: 0, body: '' })));`;
  const result = stack.tryExec('api', ['/nodejs/bin/node', '-e', script]);
  if (result.status !== 0) return { status: 0, body: '' };
  return JSON.parse(result.stdout.trim()) as { status: number; body: string };
}
