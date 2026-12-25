// SPDX-License-Identifier: AGPL-3.0-only
// Hermes has no Web Crypto. `@dawwen/sync/client` makes the ids of commands with `crypto.getRandomValues`, and the key of
// the database comes from it too (database.native.ts), so the phone gets it from expo-crypto: the system's own random
// source (SecRandomCopyBytes, SecureRandom). Loaded first by index.ts. Browsers have their own: see web-crypto.ts.
import { getRandomValues } from 'expo-crypto';

if (typeof globalThis.crypto?.getRandomValues !== 'function') {
  Object.defineProperty(globalThis, 'crypto', {
    value: { ...globalThis.crypto, getRandomValues },
    configurable: true,
  });
}
