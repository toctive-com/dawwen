// SPDX-License-Identifier: AGPL-3.0-only
import type { components } from '@dawwen/api-client';

export type SessionTokens = components['schemas']['Session_Output'];
export type DeviceInput = components['schemas']['DeviceInput'];

/** What survives a restart. The web app has no `refreshToken`: the API keeps it in an HttpOnly cookie. */
export interface StoredSession {
  userId: string;
  tenantId: string;
  deviceId: string;
  refreshToken?: string;
}

/**
 * Where a platform keeps the session (02-architecture §4.2): the secure store of the phone, the keychain of the computer,
 * or, on the web, only the ids next to the cookie of the API.
 */
export interface TokenStore {
  readSession: () => Promise<StoredSession | undefined>;
  writeSession: (session: StoredSession) => Promise<void>;
  /** Forgets the session. The device id stays, so the next sign-in keeps the row of this device. */
  clearSession: () => Promise<void>;
  readDeviceId: () => Promise<string | undefined>;
}

export type PasskeyCreationOptions = components['schemas']['PasskeyCreationOptions_Output'];
export type PasskeyRequestOptions = components['schemas']['PasskeyRequestOptions_Output'];
export type PasskeyRegistration = components['schemas']['PasskeyRegistrationResponse'];
export type PasskeyAssertion = components['schemas']['PasskeyAuthenticationResponse'];
export type Passkey = components['schemas']['Passkey_Output'];
export type Device = components['schemas']['Device_Output'];

/**
 * The passkeys of this platform (WebAuthn, T0.4-05). The browser has them through `navigator.credentials`; the phones
 * and the desktop app do not yet (passkey.native.ts). A refusal or a cancel by the user rejects with the browser's
 * `NotAllowedError` or `AbortError`.
 */
export interface Passkeys {
  isSupported: () => boolean;
  create: (options: PasskeyCreationOptions) => Promise<PasskeyRegistration>;
  get: (options: PasskeyRequestOptions) => Promise<PasskeyAssertion>;
}
