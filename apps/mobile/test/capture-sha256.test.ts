// SPDX-License-Identifier: AGPL-3.0-only
// The SHA-256 that hashes a recording while it is written (src/capture/sha256.ts), against Node's.
import { createHash } from 'node:crypto';
import { Sha256 } from '../src/capture/sha256';

const node = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function bytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = (i * 31 + 7) & 0xff;
  return out;
}

test('the known hashes of the empty input and of "abc"', () => {
  expect(new Sha256().hex()).toBe(
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  expect(new Sha256().update(new TextEncoder().encode('abc')).hex()).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test.each([1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 100_003])(
  'a %i-byte input hashes like Node, whole and in pieces',
  (length) => {
    const input = bytes(length);
    expect(new Sha256().update(input).hex()).toBe(node(input));
    const pieces = new Sha256();
    for (let at = 0, step = 1; at < length; at += step, step = (step * 3) % 97 || 1)
      pieces.update(input.subarray(at, at + step));
    expect(pieces.hex()).toBe(node(input));
  },
);

test('a finished hash takes no more input', () => {
  const hash = new Sha256();
  hash.hex();
  expect(() => hash.update(new Uint8Array(1))).toThrow('finished');
  expect(() => hash.hex()).toThrow('finished');
});
