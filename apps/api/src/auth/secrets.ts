// SPDX-License-Identifier: AGPL-3.0-only
// Opaque tokens and the hashes that are stored instead of them.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createIdGenerator } from '@dawwen/core';

/** UUIDv7 for rows that the server creates (02-architecture §2.1). */
export const newId = createIdGenerator({
  now: () => Date.now(),
  randomBytes: (length) => randomBytes(length),
});

/** 256 random bits, as text for a URL, a cookie or a JSON body. */
export const newSecret = (): string => randomBytes(32).toString('base64url');

/** Six digits, with leading zeros. */
export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** What the database keeps of a token: it cannot be turned back into the token. */
export const hashSecret = (secret: string): Buffer => createHash('sha256').update(secret).digest();

/** Compares in constant time, so the time of an answer does not tell how much of a guess was right. */
export function sameHash(a: Uint8Array | null | undefined, b: Uint8Array): boolean {
  return a !== null && a !== undefined && a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Keyed hashes for the security trail: the same email or address gives the same value, but nobody without the key can
 * test a guess against it (02-architecture §2.2 `security_events`).
 */
export interface Hasher {
  email(email: string): string;
  ip(ip: string): Buffer;
  /**
   * A 6-digit code has only a million values, so a plain hash would be read back from a copy of the database at once.
   * Keyed, and bound to its row.
   */
  code(tokenHash: Uint8Array, code: string): Buffer;
  /** Signs an invite for one email until a moment in seconds (`DAWWEN_SIGNUP_MODE=invite`). */
  invite(email: string, expiresAt: number): Buffer;
  /** Signs the one-tap revoke of a new device, sent in the new-device alert (§4.2). */
  revoke(tenantId: string, deviceId: string, expiresAt: number): Buffer;
}

export function createHasher(key: Uint8Array): Hasher {
  const mac = (kind: string, value: string) =>
    createHmac('sha256', key).update(`${kind}\0${value}`).digest();
  return {
    email: (email) => mac('email', email.trim().toLowerCase()).toString('base64url'),
    ip: (ip) => mac('ip', ip),
    code: (tokenHash, code) => mac('code', `${Buffer.from(tokenHash).toString('hex')}:${code}`),
    invite: (email, expiresAt) => mac('invite', `${email.trim().toLowerCase()}:${expiresAt}`),
    revoke: (tenantId, deviceId, expiresAt) =>
      mac('revoke', `${tenantId}:${deviceId}:${expiresAt}`),
  };
}
