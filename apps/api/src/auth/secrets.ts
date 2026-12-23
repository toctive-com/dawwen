// SPDX-License-Identifier: AGPL-3.0-only
// Opaque tokens and the hashes that are stored instead of them.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256 random bits, as text for a URL, a cookie or a JSON body. */
export const newSecret = (): string => randomBytes(32).toString('base64url');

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
}

export function createHasher(key: Uint8Array): Hasher {
  const mac = (kind: string, value: string) =>
    createHmac('sha256', key).update(`${kind}\0${value}`).digest();
  return {
    email: (email) => mac('email', email.trim().toLowerCase()).toString('base64url'),
    ip: (ip) => mac('ip', ip),
  };
}
