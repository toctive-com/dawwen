// SPDX-License-Identifier: AGPL-3.0-only
// Passkeys in the browser (T0.4-05), through the WebAuthn API. The desktop app's web view is unreliable with WebAuthn
// (02-architecture §4.2), so it signs in with the emailed code in M0. Phones use passkey.native.ts.
import {
  browserSupportsWebAuthn,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { isTauri } from '@tauri-apps/api/core';
import type { PasskeyAssertion, PasskeyRegistration, Passkeys } from './types';

export const passkeys: Passkeys = {
  isSupported: () => !isTauri() && browserSupportsWebAuthn(),
  // The options and answers are the WebAuthn JSON of the API's schema; the library has its own names for the same types.
  create: async (options) =>
    (await startRegistration({
      optionsJSON: options as PublicKeyCredentialCreationOptionsJSON,
    })) as PasskeyRegistration,
  get: async (options) =>
    (await startAuthentication({
      optionsJSON: options as PublicKeyCredentialRequestOptionsJSON,
    })) as PasskeyAssertion,
};
