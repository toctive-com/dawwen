// SPDX-License-Identifier: AGPL-3.0-only
// Envelope encryption (02-architecture §8.4): every value has its own data key, and the master key encrypts only those.
// So a new master key means writing the small data keys again, not the values.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** The encrypted columns of a row. */
export interface Sealed {
  ciphertext: Buffer;
  dek_wrapped: Buffer;
  key_version: number;
}

/** The message never says more, because the details could help an attacker. */
export class SecretError extends Error {
  override name = 'SecretError';
}

const CIPHER = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** The result is the IV, the tag and the encrypted data. `context` is not stored, but must be the same for opening. */
function encrypt(key: Buffer, data: Buffer, context: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function decrypt(key: Buffer, data: Buffer, context: string): Buffer {
  try {
    const start = IV_BYTES + TAG_BYTES;
    const decipher = createDecipheriv(CIPHER, key, data.subarray(0, IV_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(data.subarray(IV_BYTES, start));
    return Buffer.concat([decipher.update(data.subarray(start)), decipher.final()]);
  } catch {
    throw new SecretError('Cannot decrypt: wrong key, wrong row or damaged data');
  }
}

/** All master keys that stored rows still need. The keys are private fields, so logging this object shows nothing. */
export class Keyring {
  readonly #keys: ReadonlyMap<number, Buffer>;
  /** The version that encrypts. */
  readonly current: number;

  /** `text` is the value of `DAWWEN_MASTER_KEY`, such as `1:<base64>,2:<base64>`. The highest version encrypts. */
  constructor(text: string) {
    const keys = new Map<number, Buffer>();
    const used = new Set<string>();
    for (const entry of text.split(',')) {
      const [, version, encoded] = /^([1-9]\d{0,5}):([A-Za-z0-9+/]{43}=)$/.exec(entry.trim()) ?? [];
      const key = Buffer.from(encoded ?? '', 'base64');
      if (version === undefined || key.length !== KEY_BYTES) {
        throw new SecretError('A master key is not of the form <version>:<32 bytes in base64>');
      }
      if (keys.has(Number(version))) throw new SecretError('Two master keys have one version');
      if (used.has(key.toString('hex'))) throw new SecretError('Two versions have one master key');
      keys.set(Number(version), key);
      used.add(key.toString('hex'));
    }
    this.#keys = keys;
    this.current = Math.max(...keys.keys());
  }

  /** `context` names the row, so encrypted data copied to another row or tenant does not open there. */
  seal(value: string, context: string): Sealed {
    const dataKey = randomBytes(KEY_BYTES);
    return {
      ciphertext: encrypt(dataKey, Buffer.from(value), context),
      ...this.#wrap(dataKey, context),
    };
  }

  open(sealed: Sealed, context: string): string {
    return decrypt(this.#unwrap(sealed, context), sealed.ciphertext, context).toString();
  }

  /** Protects the data key with the current master key. The value itself stays as it is. */
  rewrap(sealed: Sealed, context: string): Omit<Sealed, 'ciphertext'> {
    return this.#wrap(this.#unwrap(sealed, context), context);
  }

  #wrap(dataKey: Buffer, context: string) {
    return {
      dek_wrapped: encrypt(this.#key(this.current), dataKey, context),
      key_version: this.current,
    };
  }

  #unwrap({ dek_wrapped, key_version }: Sealed, context: string): Buffer {
    return decrypt(this.#key(key_version), dek_wrapped, context);
  }

  #key(version: number): Buffer {
    const key = this.#keys.get(version);
    if (!key) throw new SecretError(`Master key version ${version} is missing`);
    return key;
  }
}
