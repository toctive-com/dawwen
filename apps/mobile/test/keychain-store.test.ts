// SPDX-License-Identifier: AGPL-3.0-only
// The desktop half: the session in the keychain of the system (02-architecture §4.2).
import { invoke, isTauri } from '@tauri-apps/api/core';
import { deviceOf, systemOf } from '../src/auth/device.ts';
import { createKeychainStore, type Keychain } from '../src/auth/keychain-store';
import { createTokenStore, tokenMode } from '../src/auth/token-store.ts';
import { SIGNED_IN } from './secure-store';

jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false), invoke: jest.fn() }));

function fakeKeychain(isAvailable = true) {
  const entries = new Map<string, string>();
  const refuse = () => Promise.reject(new Error('unavailable'));
  const keychain: Keychain = {
    read: (name) => (isAvailable ? Promise.resolve(entries.get(name) ?? null) : refuse()),
    write: (name, value) =>
      isAvailable ? Promise.resolve(void entries.set(name, value)) : refuse(),
    remove: (name) => (isAvailable ? Promise.resolve(void entries.delete(name)) : refuse()),
  };
  return { entries, keychain };
}

test('the desktop app keeps the session with its refresh token in the keychain', async () => {
  const { entries, keychain } = fakeKeychain();
  const store = createKeychainStore(keychain);
  await store.writeSession(SIGNED_IN);
  await expect(createKeychainStore(keychain).readSession()).resolves.toEqual(SIGNED_IN);
  await store.clearSession();
  expect(entries.has('session')).toBe(false);
  await expect(store.readDeviceId()).resolves.toBe(SIGNED_IN.deviceId);
});

test('without a keychain the session lasts until the window closes, and nothing goes to a file', async () => {
  const { keychain } = fakeKeychain(false);
  const store = createKeychainStore(keychain);
  await expect(store.readSession()).resolves.toBeUndefined();
  await store.writeSession(SIGNED_IN);
  await expect(store.readSession()).resolves.toEqual(SIGNED_IN);
  await store.clearSession();
  await expect(store.readSession()).resolves.toBeUndefined();
  await expect(createKeychainStore(keychain).readDeviceId()).resolves.toBeUndefined();
});

test('the store talks to the commands of the desktop app', async () => {
  jest.mocked(invoke).mockResolvedValue(null);
  await createKeychainStore().clearSession();
  await createKeychainStore().readDeviceId();
  await createKeychainStore().writeSession(SIGNED_IN);
  expect(jest.mocked(invoke).mock.calls).toEqual([
    ['keychain_delete', { name: 'session' }],
    ['keychain_read', { name: 'device' }],
    ['keychain_write', { name: 'session', value: JSON.stringify(SIGNED_IN) }],
    ['keychain_write', { name: 'device', value: SIGNED_IN.deviceId }],
  ]);
});

test('inside Tauri the bundle of the web uses the keychain and sends the token in the body', async () => {
  expect(tokenMode()).toBe('cookie');
  expect(deviceOf('en')).toMatchObject({ platform: 'web', form_factor: 'web' });
  jest.mocked(isTauri).mockReturnValue(true);
  jest.mocked(invoke).mockResolvedValue(null);
  expect(tokenMode()).toBe('body');
  expect(deviceOf('ar')).toMatchObject({ form_factor: 'desktop', locale: 'ar' });
  await createTokenStore().readSession();
  expect(invoke).toHaveBeenLastCalledWith('keychain_read', { name: 'session' });
});

test.each([
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'macos'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131.0', 'windows'],
  ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15', 'linux'],
])('%s is %s', (userAgent, system) => {
  expect(systemOf(userAgent)).toBe(system);
});
