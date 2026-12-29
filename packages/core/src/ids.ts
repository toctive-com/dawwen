// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { sha1 } from './sha1.js';

export interface IdSource {
  now: () => number;
  /** Cryptographic random bytes: `crypto.getRandomValues` on servers and the web, expo-crypto in the app. */
  randomBytes: (length: number) => Uint8Array;
}

/**
 * Makes UUIDv7 ids (RFC 9562): unique on every device, and in the order in which this generator made them, also within
 * one millisecond and when the clock goes back.
 */
export function createIdGenerator({ now, randomBytes }: IdSource): () => string {
  let time = 0;
  let counter = 0;
  return () => {
    const bytes = randomBytes(10);
    const current = now();
    if (current > time) {
      time = current;
      // Half of the range, so there is room to count up.
      counter = (((bytes[8] ?? 0) << 8) | (bytes[9] ?? 0)) & 0x7ff;
    } else if (++counter > 0xfff) {
      time += 1;
      counter = 0;
    }
    const hex = [...bytes.slice(0, 8)].map((byte, index) =>
      (index === 0 ? (byte & 0x3f) | 0x80 : byte).toString(16).padStart(2, '0'),
    );
    const stamp = time.toString(16).padStart(12, '0');
    return [
      stamp.slice(0, 8),
      stamp.slice(8),
      `7${counter.toString(16).padStart(3, '0')}`,
      hex.slice(0, 2).join(''),
      hex.slice(2).join(''),
    ].join('-');
  };
}

/**
 * The id of a row with a natural key (02-architecture §2.1): a UUIDv5 of the tenant, the table and the key. A device and
 * the server that create the same row get the same id.
 */
export function deterministicId(tenantId: string, table: string, ...key: string[]): string {
  // As JSON, so that ["a", "b/c"] and ["a/b", "c"] differ.
  const name = utf8(JSON.stringify([table, ...key]));
  const tenant = tenantId.replaceAll('-', '').match(/../g) ?? [];
  const hash = sha1(Uint8Array.from([...tenant.map((byte) => parseInt(byte, 16)), ...name]));
  const hex = [...hash.slice(0, 16)]
    .map((byte, index) => {
      if (index === 6) return (byte & 0x0f) | 0x50;
      return index === 8 ? (byte & 0x3f) | 0x80 : byte;
    })
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

const utf8 = (text: string) =>
  [...encodeURIComponent(text).matchAll(/%(..)|(.)/g)].map(([, byte, char = '']) =>
    byte === undefined ? char.charCodeAt(0) : parseInt(byte, 16),
  );

/**
 * An id in lower case. A deterministic id hashes the text of its key (§2.3), so "ABC…" and "abc…" would give two links
 * of one pair; and a device keeps ids as text, where the server keeps uuids. Every argument that ends up in a
 * deterministic id goes through it.
 */
export const idSchema = z.uuid().transform((id) => id.toLowerCase());
