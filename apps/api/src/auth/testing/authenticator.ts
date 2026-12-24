// SPDX-License-Identifier: AGPL-3.0-only
// A software passkey for integration tests: an ES256 key that answers WebAuthn challenges the way a platform
// authenticator does (attestation `none`, user verified). The browser tests use Chromium's virtual authenticator.
import {
  createHash,
  createSign,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
} from 'node:crypto';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';

type Cbor =
  number | string | Uint8Array | ReadonlyMap<number | string, Cbor> | { [key: string]: Cbor };

/** The few CBOR types that an attestation object and a COSE key use (RFC 8949). */
export function cbor(value: Cbor): Buffer {
  const head = (major: number, length: number): Buffer => {
    if (length < 24) return Buffer.from([(major << 5) | length]);
    if (length < 0x100) return Buffer.from([(major << 5) | 24, length]);
    if (length < 0x10000) {
      const out = Buffer.alloc(3);
      out[0] = (major << 5) | 25;
      out.writeUInt16BE(length, 1);
      return out;
    }
    const out = Buffer.alloc(5);
    out[0] = (major << 5) | 26;
    out.writeUInt32BE(length, 1);
    return out;
  };
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value]);
  const entries: [number | string, Cbor][] =
    value instanceof Map
      ? [...(value as ReadonlyMap<number | string, Cbor>).entries()]
      : Object.entries(value as Record<string, Cbor>);
  return Buffer.concat([
    head(5, entries.length),
    ...entries.flatMap(([key, item]) => [cbor(key), cbor(item)]),
  ]);
}

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();
const b64 = (data: Uint8Array) => Buffer.from(data).toString('base64url');

/** User present, user verified, attested credential data included. */
const FLAGS = { up: 0x01, uv: 0x04, at: 0x40 };

export interface Ceremony {
  challenge: string;
  user?: { id: string };
}

export class SoftAuthenticator {
  readonly credentialId = randomBytes(16);
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  /** The signature counter, incremented by each assertion. Leave at 0 for an authenticator that does not count. */
  counter = 0;
  /** The user handle that `register` received, which a discoverable passkey returns at sign-in. */
  userHandle: string | undefined;
  private readonly counts: boolean;

  constructor(
    readonly rpId: string,
    readonly origin: string,
    { counts = true }: { counts?: boolean } = {},
  ) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = privateKey;
    this.publicKey = publicKey;
    this.counts = counts;
  }

  get id(): string {
    return b64(this.credentialId);
  }

  /** What `navigator.credentials.create()` returns for these options. */
  register(
    options: Ceremony,
    { origin = this.origin, rpId = this.rpId, verified = true } = {},
  ): RegistrationResponseJSON {
    this.userHandle = options.user?.id;
    const clientData = this.clientData('webauthn.create', options.challenge, origin);
    const jwk = this.publicKey.export({ format: 'jwk' });
    const coseKey = new Map<number, Cbor>([
      [1, 2], // EC2
      [3, -7], // ES256
      [-1, 1], // P-256
      [-2, Buffer.from(jwk.x ?? '', 'base64url')],
      [-3, Buffer.from(jwk.y ?? '', 'base64url')],
    ]);
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(this.credentialId.length);
    const authData = Buffer.concat([
      this.authHead(rpId, FLAGS.up | (verified ? FLAGS.uv : 0) | FLAGS.at, this.counter),
      Buffer.alloc(16), // AAGUID: none
      idLength,
      this.credentialId,
      cbor(coseKey),
    ]);
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
      response: {
        clientDataJSON: b64(clientData),
        attestationObject: b64(cbor({ fmt: 'none', attStmt: {}, authData })),
        transports: ['internal', 'hybrid'],
      },
    };
  }

  /** What `navigator.credentials.get()` returns for these options. */
  assert(
    options: Ceremony,
    { origin = this.origin, rpId = this.rpId, verified = true, userHandle = this.userHandle } = {},
  ): AuthenticationResponseJSON {
    if (this.counts) this.counter += 1;
    const clientData = this.clientData('webauthn.get', options.challenge, origin);
    const authData = this.authHead(rpId, FLAGS.up | (verified ? FLAGS.uv : 0), this.counter);
    const signer = createSign('SHA256');
    signer.update(Buffer.concat([authData, sha256(clientData)]));
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
      response: {
        clientDataJSON: b64(clientData),
        authenticatorData: b64(authData),
        signature: b64(signer.sign(this.privateKey)),
        ...(userHandle !== undefined && { userHandle }),
      },
    };
  }

  private authHead(rpId: string, flags: number, counter: number): Buffer {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(counter);
    return Buffer.concat([sha256(rpId), Buffer.from([flags]), count]);
  }

  private clientData(type: string, challenge: string, origin: string): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }), 'utf8');
  }
}
