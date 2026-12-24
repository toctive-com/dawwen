// SPDX-License-Identifier: AGPL-3.0-only
// The browser's passkeys: WebAuthn through @simplewebauthn/browser. Phones have none until a native module (T0.4-05).
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { isTauri } from '@tauri-apps/api/core';
import { passkeys as phone } from '../src/auth/passkey.native.ts';
import { passkeys } from '../src/auth/passkey.ts';

jest.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: jest.fn(() => true),
  startRegistration: jest.fn(() => Promise.resolve({ id: 'made' })),
  startAuthentication: jest.fn(() => Promise.resolve({ id: 'used' })),
}));
jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false) }));

const CREATION = {
  challenge: 'c'.repeat(43),
  rp: { name: 'Dawwen' },
  user: { id: 'u', name: 'owner@example.com', displayName: 'owner@example.com' },
  pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
};
const REQUEST = { challenge: 'd'.repeat(43) };

test('[T0.4-05] a browser makes and uses passkeys with the options of the API', async () => {
  expect(passkeys.isSupported()).toBe(true);
  await expect(passkeys.create(CREATION)).resolves.toEqual({ id: 'made' });
  expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: CREATION });
  await expect(passkeys.get(REQUEST)).resolves.toEqual({ id: 'used' });
  expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: REQUEST });
});

test('the desktop app and a browser without WebAuthn offer no passkey', () => {
  jest.mocked(isTauri).mockReturnValueOnce(true);
  expect(passkeys.isSupported()).toBe(false);
  jest.mocked(browserSupportsWebAuthn).mockReturnValueOnce(false);
  expect(passkeys.isSupported()).toBe(false);
});

test('phones offer no passkey until the native module, and refuse to make or use one', async () => {
  expect(phone.isSupported()).toBe(false);
  await expect(phone.create(CREATION)).rejects.toThrow(/not available/);
  await expect(phone.get(REQUEST)).rejects.toThrow(/not available/);
});
