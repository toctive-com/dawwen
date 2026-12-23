// SPDX-License-Identifier: AGPL-3.0-only
import { testId } from '@dawwen/testing';
import { base64url, importPKCS8, SignJWT } from 'jose';
import { beforeAll, describe, expect, test } from 'vitest';
import {
  createTokenKeys,
  generateSigningKeys,
  InvalidTokenError,
  keyIdOf,
  type SigningKeys,
  TOKEN_SECONDS,
  type TokenKeys,
} from './keys.js';

const now = new Date('2026-12-23T10:00:00Z');
const claims = { sub: testId(1), tenant_id: testId(2), device_id: testId(3) };
const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);

let current: SigningKeys;
let retired: SigningKeys;
let keys: TokenKeys;

beforeAll(async () => {
  current = await generateSigningKeys(now);
  retired = await generateSigningKeys(new Date('2026-09-01T00:00:00Z'));
  keys = await createTokenKeys({
    ...current,
    publicKeys: [...current.publicKeys, ...retired.publicKeys],
  });
});

const refused = (token: string, audience: 'api' | 'powersync' = 'api', at = now) =>
  expect(keys.verify(token, audience, at)).rejects.toBeInstanceOf(InvalidTokenError);

/** Signs whatever a test needs, with the current private key. */
async function forge(
  payload: Record<string, unknown>,
  header: Record<string, unknown> = {},
  signer = current,
) {
  const key = await importPKCS8(signer.privateKeyPem, 'RS256');
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: signer.kid, ...header })
    .sign(key);
}

test('a key id is the month and the start of the JWK thumbprint', async () => {
  expect(current.kid).toMatch(/^202612-[0-9a-f]{8}$/);
  const [{ kty, n, e } = { kty: '', n: '', e: '' }] = current.publicKeys;
  expect(await keyIdOf({ kty, n, e }, now)).toBe(current.kid);
});

test('an access token carries the user, tenant and device, for 10 minutes', async () => {
  const token = await keys.sign('api', claims, now);
  const [header = '', payload = ''] = token.split('.');
  expect(JSON.parse(new TextDecoder().decode(base64url.decode(header)))).toEqual({
    alg: 'RS256',
    kid: current.kid,
    typ: 'JWT',
  });
  expect(JSON.parse(new TextDecoder().decode(base64url.decode(payload)))).toEqual({
    ...claims,
    aud: 'api',
    iat: now.getTime() / 1000,
    exp: now.getTime() / 1000 + TOKEN_SECONDS,
  });
  expect(await keys.verify(token, 'api', later(TOKEN_SECONDS - 1))).toEqual(claims);
  await refused(token, 'api', later(TOKEN_SECONDS + 1));
});

describe('[F0.4-AC10] the audience must be exactly the one asked for', () => {
  test('a PowerSync token is refused by the API, and an API token by the sync path', async () => {
    await refused(await keys.sign('powersync', claims, now), 'api');
    await refused(await keys.sign('api', claims, now), 'powersync');
    expect(await keys.verify(await keys.sign('powersync', claims, now), 'powersync', now)).toEqual(
      claims,
    );
  });

  test('a token for both audiences is refused by both', async () => {
    const both = await forge({
      ...claims,
      aud: ['api', 'powersync'],
      iat: now.getTime() / 1000,
      exp: now.getTime() / 1000 + 60,
    });
    await refused(both, 'api');
    await refused(both, 'powersync');
  });
});

describe('only our keys, only RS256', () => {
  const payload = () => ({
    ...claims,
    aud: 'api',
    iat: now.getTime() / 1000,
    exp: now.getTime() / 1000 + 60,
  });

  test('a token with an unknown kid is refused', async () => {
    const stranger = await generateSigningKeys(now);
    await refused(await forge(payload(), {}, stranger));
    await refused(await forge(payload(), { kid: 'unknown' }));
  });

  test('alg none and HS256 with the public key are refused', async () => {
    const encode = (part: object) => base64url.encode(JSON.stringify(part));
    const unsigned = `${encode({ alg: 'none', kid: current.kid })}.${encode(payload())}.`;
    await refused(unsigned);

    const publicKey = new TextEncoder().encode(JSON.stringify(current.publicKeys[0]));
    const hmac = await new SignJWT(payload())
      .setProtectedHeader({ alg: 'HS256', kid: current.kid })
      .sign(publicKey);
    await refused(hmac);
  });

  test('a token without its claims, or from the future, is refused', async () => {
    const { device_id: _, ...rest } = payload();
    await refused(await forge(rest));
    await refused(await forge({ ...payload(), sub: 'not-a-uuid' }));
    await refused(await forge({ ...payload(), iat: now.getTime() / 1000 + 3600 }));
    await refused('not.a.token');
  });
});

describe('rotation (02-architecture §8.4)', () => {
  test('a retired key verifies during the overlap and is refused once removed', async () => {
    const old = await createTokenKeys(retired);
    const token = await old.sign('api', claims, now);
    expect(await keys.verify(token, 'api', now)).toEqual(claims);

    const afterOverlap = await createTokenKeys(current);
    await expect(afterOverlap.verify(token, 'api', now)).rejects.toBeInstanceOf(InvalidTokenError);
    expect(afterOverlap.jwks.keys.map(({ kid }) => kid)).toEqual([current.kid]);
  });

  test('an emergency rotation refuses tokens issued before JWT_MIN_IAT', async () => {
    const token = await keys.sign('api', claims, now);
    const emergency = await createTokenKeys({ ...current, minIssuedAt: later(1) });
    await expect(emergency.verify(token, 'api', later(2))).rejects.toBeInstanceOf(
      InvalidTokenError,
    );
    const fresh = await emergency.sign('api', claims, later(2));
    expect(await emergency.verify(fresh, 'api', later(2))).toEqual(claims);
  });

  test('the JWKS serves public keys only, pinned to RS256', () => {
    expect(keys.jwks.keys).toHaveLength(2);
    for (const key of keys.jwks.keys) {
      expect(Object.keys(key).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n', 'use']);
      expect(key).toMatchObject({ alg: 'RS256', use: 'sig', kty: 'RSA' });
    }
  });

  test('a configuration that cannot sign valid tokens does not start', async () => {
    const both = [...current.publicKeys, ...retired.publicKeys];
    await expect(
      createTokenKeys({ ...current, kid: retired.kid, publicKeys: both }),
    ).rejects.toThrow('does not belong');
    await expect(createTokenKeys({ ...current, publicKeys: retired.publicKeys })).rejects.toThrow(
      'lacks the key',
    );
    await expect(
      createTokenKeys({ ...current, publicKeys: [...current.publicKeys, ...current.publicKeys] }),
    ).rejects.toThrow('same kid twice');
  });
});
