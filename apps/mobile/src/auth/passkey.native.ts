// SPDX-License-Identifier: AGPL-3.0-only
// Passkeys on iOS and Android need a native module and the associated domains of D-014: the app's Team ID and signing
// certificate in /.well-known (infra/web/well-known), which exist only with the store accounts (D-015). Until then the
// phones sign in with the emailed code, and the server already verifies their passkeys the same way as the browser's.
// A native module implements `Passkeys` (types.ts) when it arrives; nothing else in the app changes.
import type { Passkeys } from './types';

const unsupported = () =>
  Promise.reject(new Error('Passkeys are not available on this device yet'));

export const passkeys: Passkeys = {
  isSupported: () => false,
  create: unsupported,
  get: unsupported,
};
