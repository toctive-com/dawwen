// SPDX-License-Identifier: AGPL-3.0-only
// The routes of a signed-in account that manage its sign-in: passkeys and the step-up that guards them (T0.4-05), and
// its devices (T0.4-09).
import { answerOf, createApiClient } from '@dawwen/api-client';
import type {
  Device,
  Passkey,
  PasskeyAssertion,
  PasskeyCreationOptions,
  PasskeyRegistration,
  PasskeyRequestOptions,
} from './types';

export interface AccountApi {
  passkeys: () => Promise<Passkey[]>;
  /** 403 `E_STEP_UP_REQUIRED` until this device has proved the level of "adding a passkey". */
  registerOptions: () => Promise<PasskeyCreationOptions>;
  register: (input: { credential: PasskeyRegistration; name?: string }) => Promise<Passkey>;
  /** Level 2. */
  removePasskey: (id: string) => Promise<void>;
  /** Level 1 on the web and the desktop app: a code to the account's email. */
  sendStepUpCode: () => Promise<void>;
  proveWithCode: (code: string) => Promise<void>;
  stepUpOptions: () => Promise<PasskeyRequestOptions>;
  /** Level 2. */
  proveWithPasskey: (credential: PasskeyAssertion) => Promise<void>;
  /** The signed-in devices and capture credentials, this one marked `is_current`. */
  devices: () => Promise<Device[]>;
  /** The owner revoke: the device is signed out and erases its local data at its next request. */
  revokeDevice: (id: string) => Promise<void>;
}

export interface AccountApiOptions {
  baseUrl: string;
  mode: 'cookie' | 'body';
  /** The session's access token, refreshed when needed. */
  accessToken: () => Promise<string>;
  /** Every refusal passes here first, so a revoked session signs out as it does in a refresh. */
  onError: (error: unknown) => Promise<void>;
}

export function createAccountApi({
  baseUrl,
  mode,
  accessToken,
  onError,
}: AccountApiOptions): AccountApi {
  const api = createApiClient({
    baseUrl,
    accessToken,
    ...(mode === 'cookie' ? { headers: { 'x-dawwen-client': 'web' } } : {}),
  });
  const call = async <T>(request: Promise<T>): Promise<T> => {
    try {
      return await request;
    } catch (error) {
      await onError(error);
      throw error;
    }
  };
  return {
    passkeys: async () => (await call(answerOf(api.GET('/v1/auth/passkeys')))).passkeys,
    registerOptions: () => call(answerOf(api.POST('/v1/auth/passkey/register/options'))),
    register: (body) => call(answerOf(api.POST('/v1/auth/passkey/register/verify', { body }))),
    removePasskey: async (id) => {
      await call(answerOf(api.DELETE('/v1/auth/passkeys/{id}', { params: { path: { id } } })));
    },
    sendStepUpCode: async () => {
      await call(answerOf(api.POST('/v1/auth/step-up/email')));
    },
    proveWithCode: async (code) => {
      await call(answerOf(api.POST('/v1/auth/step-up/email/verify', { body: { code } })));
    },
    stepUpOptions: () => call(answerOf(api.POST('/v1/auth/step-up/passkey/options'))),
    proveWithPasskey: async (credential) => {
      await call(answerOf(api.POST('/v1/auth/step-up/passkey/verify', { body: { credential } })));
    },
    devices: async () => (await call(answerOf(api.GET('/v1/devices')))).devices,
    revokeDevice: async (id) => {
      await call(answerOf(api.DELETE('/v1/devices/{id}', { params: { path: { id } } })));
    },
  };
}
