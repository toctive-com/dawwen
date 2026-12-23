// SPDX-License-Identifier: AGPL-3.0-only
// Access and sync tokens: RS256 JWTs signed by the API alone (02-architecture §4.2, §8.4).
import { createPrivateKey, createPublicKey, KeyObject } from 'node:crypto';
import {
  calculateJwkThumbprint,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  importJWK,
  importPKCS8,
  type JWK,
  jwtVerify,
  SignJWT,
} from 'jose';
import { z } from 'zod';

/** API access tokens and PowerSync tokens live 10 minutes. */
export const TOKEN_SECONDS = 600;

export type Audience = 'api' | 'powersync';

export interface TokenClaims {
  /** The user. */
  sub: string;
  tenant_id: string;
  device_id: string;
}

const ALGORITHM = 'RS256';

const claimsSchema = z.object({
  sub: z.uuid(),
  tenant_id: z.uuid(),
  device_id: z.uuid(),
  aud: z.string(),
  iat: z.number(),
});

/** A public key of `JWT_PUBLIC_KEYS`. Only RSA keys for RS256; private parts are refused. */
export const publicJwkSchema = z
  .object({
    kty: z.literal('RSA'),
    kid: z.string().min(1),
    n: z.string().min(1),
    e: z.string().min(1),
    alg: z.literal(ALGORITHM).optional(),
    use: z.literal('sig').optional(),
  })
  .strict();

export type PublicJwk = z.infer<typeof publicJwkSchema>;

/** A key as the JWKS serves it: pinned to RS256 and to signatures. */
export type ServedJwk = PublicJwk & { alg: typeof ALGORITHM; use: 'sig' };

export interface SigningKeys {
  /** PKCS#8 PEM of the private key. */
  privateKeyPem: string;
  kid: string;
  /** Every key that tokens may be signed with: the current one, and retired ones during the overlap. */
  publicKeys: PublicJwk[];
  /** Tokens issued before this moment are refused, even if a key still verifies them (emergency rotation). */
  minIssuedAt?: Date;
}

/** Thrown for every token that is not valid. It says nothing about why, because the reason helps an attacker. */
export class InvalidTokenError extends Error {
  override name = 'InvalidTokenError';
}

/** `<YYYYMM>-<first 8 hex of the JWK thumbprint>` (§8.4). */
export async function keyIdOf(publicKey: JWK, at: Date): Promise<string> {
  const thumbprint = Buffer.from(await calculateJwkThumbprint(publicKey), 'base64url');
  const month = `${at.getUTCFullYear()}${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
  return `${month}-${thumbprint.toString('hex').slice(0, 8)}`;
}

/** For development and tests: a fresh pair that lives as long as the process. */
export async function generateSigningKeys(at = new Date()): Promise<SigningKeys> {
  const { privateKey, publicKey } = await generateKeyPair(ALGORITHM, { extractable: true });
  const jwk = await exportJWK(publicKey);
  const kid = await keyIdOf(jwk, at);
  const privateKeyPem = KeyObject.from(privateKey)
    .export({ type: 'pkcs8', format: 'pem' })
    .toString();
  return { privateKeyPem, kid, publicKeys: [publicJwkSchema.parse({ ...jwk, kid })] };
}

export interface TokenKeys {
  sign(audience: Audience, claims: TokenClaims, now: Date): Promise<string>;
  /** The claims of a token for exactly this audience. Throws `InvalidTokenError`. */
  verify(token: string, audience: Audience, now: Date): Promise<TokenClaims>;
  /** What `/.well-known/jwks.json` serves. */
  readonly jwks: { keys: ServedJwk[] };
}

export async function createTokenKeys({
  privateKeyPem,
  kid,
  publicKeys,
  minIssuedAt,
}: SigningKeys): Promise<TokenKeys> {
  const privateKey = await importPKCS8(privateKeyPem, ALGORITHM);
  const current = publicKeys.find((key) => key.kid === kid);
  if (!current) throw new Error('JWT_PUBLIC_KEYS lacks the key of JWT_SIGNING_KID');
  // A signing key whose public half is not served would sign tokens that nobody accepts.
  const derived = createPublicKey(createPrivateKey(privateKeyPem)).export({ format: 'jwk' });
  if (derived.n !== current.n || derived.e !== current.e) {
    throw new Error('JWT_SIGNING_KEY_PEM does not belong to the key JWT_SIGNING_KID');
  }
  if (new Set(publicKeys.map((key) => key.kid)).size !== publicKeys.length) {
    throw new Error('JWT_PUBLIC_KEYS has the same kid twice');
  }
  const keys = publicKeys.map((key): ServedJwk => ({ ...key, alg: ALGORITHM, use: 'sig' }));
  // Keys are pinned to RS256: a token with `alg: none` or HS256 is refused before any key is used.
  const keySet = createLocalJWKSet({ keys });
  await Promise.all(keys.map((key) => importJWK(key, ALGORITHM)));
  const minIat = minIssuedAt ? Math.floor(minIssuedAt.getTime() / 1000) : 0;

  return {
    jwks: { keys },
    sign: (audience, { sub, tenant_id, device_id }, now) => {
      const iat = Math.floor(now.getTime() / 1000);
      return new SignJWT({ tenant_id, device_id })
        .setProtectedHeader({ alg: ALGORITHM, kid, typ: 'JWT' })
        .setSubject(sub)
        .setAudience(audience)
        .setIssuedAt(iat)
        .setExpirationTime(iat + TOKEN_SECONDS)
        .sign(privateKey);
    },
    async verify(token, audience, now) {
      let payload: unknown;
      try {
        ({ payload } = await jwtVerify(token, keySet, {
          algorithms: [ALGORITHM],
          currentDate: now,
          requiredClaims: ['exp', 'iat', 'sub', 'aud'],
        }));
      } catch (error) {
        throw new InvalidTokenError('Token refused', { cause: error });
      }
      const claims = claimsSchema.safeParse(payload);
      // jose accepts ["api", "powersync"] when asked for "api" (SPIKE-03), so the audience is compared as text.
      if (!claims.success || claims.data.aud !== audience || claims.data.iat < minIat) {
        throw new InvalidTokenError('Token refused');
      }
      if (claims.data.iat > Math.floor(now.getTime() / 1000) + 60) {
        throw new InvalidTokenError('Token refused');
      }
      const { sub, tenant_id, device_id } = claims.data;
      return { sub, tenant_id, device_id };
    },
  };
}
