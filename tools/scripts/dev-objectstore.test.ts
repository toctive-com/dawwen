// SPDX-License-Identifier: AGPL-3.0-only
// The steps of the setup against a fake `garage` command line. dev-objectstore.integration.test.ts runs it on Garage.
import { expect, test } from 'vitest';
import { DEV_OBJECT_STORE, type Garage, setUpObjectStore } from './dev-objectstore.ts';

const { bucket, accessKeyId } = DEV_OBJECT_STORE;

/** A store with the given state that records the commands it was given. */
function fakeGarage(state: { role?: boolean; bucket?: boolean; key?: boolean; rights?: string }) {
  const calls: string[] = [];
  const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
  const garage: Garage = (args) => {
    const command = args.join(' ');
    calls.push(command);
    if (command === 'layout show') {
      return ok(
        state.role
          ? '==== CURRENT CLUSTER LAYOUT ====\nID  Tags  Zone  Capacity\nabc  dev  1000.0 MB\n\nCurrent cluster layout version: 3'
          : 'No nodes currently have a role in the cluster.\n\nCurrent cluster layout version: 0',
      );
    }
    if (command === 'node id --quiet') return ok('967634549bf422c2c21f@127.0.0.1:3901\n');
    if (command === `bucket info ${bucket}`) {
      if (!state.bucket)
        return { status: 1, stdout: '', stderr: 'INFO connected\nError: no such bucket' };
      const keys =
        state.rights === undefined ? '' : `${state.rights}  ${accessKeyId}  dawwen-dev\n`;
      return ok(`==== KEYS FOR THIS BUCKET ====\nPermissions  Access key  Local aliases\n${keys}`);
    }
    if (command === `key info ${accessKeyId}`)
      return state.key ? ok() : { status: 1, stdout: '', stderr: '' };
    if (command === `bucket create ${bucket}`) state.bucket = true;
    if (command.startsWith('bucket allow')) state.rights = 'RWO';
    return ok();
  };
  return { garage, calls };
}

test('a fresh store gets a layout, the bucket, the key and its rights', () => {
  const { garage, calls } = fakeGarage({});
  expect(setUpObjectStore(garage)).toEqual(['layout', 'bucket', 'key', 'access']);
  expect(calls).toContain('layout assign --zone dev --capacity 1G 967634549bf422c2c21f');
  expect(calls).toContain('layout apply --version 1');
  expect(calls).toContain(
    `key import --yes -n dawwen-dev ${accessKeyId} ${DEV_OBJECT_STORE.secretAccessKey}`,
  );
  expect(calls).toContain(`bucket allow --read --write --owner ${bucket} --key ${accessKeyId}`);
});

test('a ready store is left as it is', () => {
  const { garage, calls } = fakeGarage({ role: true, bucket: true, key: true, rights: 'RWO' });
  expect(setUpObjectStore(garage)).toEqual([]);
  expect(calls.filter((call) => !/^(layout show|bucket info|key info)/.test(call))).toEqual([]);
});

test('only what is missing is added, such as the rights of a key that only reads', () => {
  const { garage, calls } = fakeGarage({ role: true, bucket: true, key: true, rights: 'R  ' });
  expect(setUpObjectStore(garage)).toEqual(['access']);
  expect(calls.some((call) => call.startsWith('layout assign'))).toBe(false);
});

test('a command that fails stops the setup with its error, without the log lines of Garage', () => {
  const garage: Garage = (args) =>
    args[0] === 'layout'
      ? {
          status: 1,
          stdout: '',
          stderr: '2026-12-25T18:48:10Z INFO garage_net: Connected\nError: no node',
        }
      : { status: 0, stdout: '', stderr: '' };
  expect(() => setUpObjectStore(garage)).toThrow(/^garage layout show failed:\nError: no node$/);
});
