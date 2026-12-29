// SPDX-License-Identifier: AGPL-3.0-only
// Prepares Garage, the object store of the development stack (compose.dev.yml), for use: gives its one node a role in
// the layout, creates the bucket and a key that may read and write it. Safe to run again: it only adds what is missing.
// Production and staging are set up by T0.6-05, not here.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureLocalCompose } from './local-compose.ts';

/**
 * Where the code on this computer finds the object store, and with which key. The key is the same on every computer and
 * is public, like the passwords of Postgres in development: the store answers on 127.0.0.1 only and holds sample data.
 */
export const DEV_OBJECT_STORE = {
  /** The S3 API of `objectstore`, published by compose.dev.yml. Path-style addresses: `<endpoint>/<bucket>/<key>`. */
  endpoint: 'http://localhost:3900',
  /** `s3_region` of the Garage settings in docker-compose.yml. */
  region: 'garage',
  /** One bucket per environment (02-architecture §8.1, E0 F0.6). */
  bucket: 'dawwen-dev',
  /** Garage's form: `GK` and 24 hex digits for the id, 64 hex digits for the secret. */
  accessKeyId: 'GK000000000000000000000000',
  secretAccessKey: '0'.repeat(64),
  keyName: 'dawwen-dev',
  /** The capacity that the layout gives the node. Garage needs one; it does not reserve the space. */
  capacity: '1G',
  zone: 'dev',
} as const;

/** A bucket with one key that may read and write it, in a store of one node. */
export interface GarageBucket {
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  keyName: string;
  capacity: string;
  zone: string;
}

export interface GarageResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** Runs the `garage` command line of the store with these arguments. */
export type Garage = (args: readonly string[]) => GarageResult;

/** What the setup did, for the terminal. */
export type Step = 'layout' | 'bucket' | 'key' | 'access';

/** Garage writes log lines to stderr before its answer; the error is the rest. */
function errorOf({ stdout, stderr }: GarageResult): string {
  return `${stderr}\n${stdout}`
    .split('\n')
    .filter((line) => line.trim() !== '' && !/\bINFO\b/.test(line))
    .join('\n');
}

function must(garage: Garage, args: readonly string[]): string {
  const result = garage(args);
  if (result.status !== 0) {
    throw new Error(`garage ${args.join(' ')} failed:\n${errorOf(result)}`);
  }
  return result.stdout;
}

const NO_ROLE = /No nodes currently have a role/;
const LAYOUT_VERSION = /Current cluster layout version: (\d+)/;

/** Returns the steps that changed something; none when the store was ready. */
export function setUpObjectStore(garage: Garage, store: GarageBucket = DEV_OBJECT_STORE): Step[] {
  const done: Step[] = [];
  // A fresh store has no layout and refuses every bucket until its node has a role.
  const layout = must(garage, ['layout', 'show']);
  if (NO_ROLE.test(layout)) {
    const node = must(garage, ['node', 'id', '--quiet']).trim().split('@')[0];
    if (!node) throw new Error('garage node id gave no id');
    must(garage, ['layout', 'assign', '--zone', store.zone, '--capacity', store.capacity, node]);
    const version = Number(LAYOUT_VERSION.exec(layout)?.[1] ?? 0);
    must(garage, ['layout', 'apply', '--version', String(version + 1)]);
    done.push('layout');
  }
  if (garage(['bucket', 'info', store.bucket]).status !== 0) {
    must(garage, ['bucket', 'create', store.bucket]);
    done.push('bucket');
  }
  if (garage(['key', 'info', store.accessKeyId]).status !== 0) {
    must(garage, [
      'key',
      'import',
      '--yes',
      '-n',
      store.keyName,
      store.accessKeyId,
      store.secretAccessKey,
    ]);
    done.push('key');
  }
  const bucket = must(garage, ['bucket', 'info', store.bucket]);
  // `bucket info` lists each key with its rights, such as `RWO  GK…  dawwen-dev`.
  const rights = new RegExp(`^\\s*(\\S+)\\s+${store.accessKeyId}\\b`, 'm').exec(bucket)?.[1] ?? '';
  if (!['R', 'W', 'O'].every((right) => rights.includes(right))) {
    must(garage, [
      'bucket',
      'allow',
      '--read',
      '--write',
      '--owner',
      store.bucket,
      '--key',
      store.accessKeyId,
    ]);
    done.push('access');
  }
  return done;
}

/** The `garage` of the running `objectstore` of `pnpm dev`. */
const devGarage: Garage = (args) =>
  captureLocalCompose('compose.dev.yml', ['exec', '-T', 'objectstore', '/garage', ...args]);

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const done = setUpObjectStore(devGarage);
  const { endpoint, bucket } = DEV_OBJECT_STORE;
  console.log(
    done.length === 0
      ? `The object store is ready: bucket ${bucket} on ${endpoint}.`
      : `The object store is ready (set up: ${done.join(', ')}): bucket ${bucket} on ${endpoint}.`,
  );
}
