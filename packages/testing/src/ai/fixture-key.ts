// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from 'node:crypto';

/** Hashes an input independently of object key order. Bytes are hashed as they are. */
export function fixtureKey(input: unknown): string {
  const hash = createHash('sha256');
  if (input instanceof Uint8Array) hash.update('bytes:').update(input);
  else hash.update('json:').update(JSON.stringify(input, sortKeys) ?? 'undefined');
  return hash.digest('hex');
}

function sortKeys(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
}
