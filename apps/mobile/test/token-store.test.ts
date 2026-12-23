// SPDX-License-Identifier: AGPL-3.0-only
// Where each platform keeps the session (02-architecture §4.2).
import * as SecureStore from 'expo-secure-store';
import { createTokenStore as phoneStore } from '../src/auth/token-store';
import { createBrowserStore as browserStore } from '../src/auth/token-store.ts';
import { items, SIGNED_IN } from './secure-store';

const { refreshToken, ...ids } = SIGNED_IN;

describe('on a phone, in the Keychain or Keystore', () => {
  beforeEach(() => {
    items.clear();
  });

  test('the session and its refresh token survive a restart, only on this device', async () => {
    const store = phoneStore();
    await expect(store.readSession()).resolves.toBeUndefined();
    await store.writeSession(SIGNED_IN);
    await expect(phoneStore().readSession()).resolves.toEqual(SIGNED_IN);
    for (const [, , options] of jest.mocked(SecureStore.setItemAsync).mock.calls) {
      expect(options).toEqual({
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      });
    }
  });

  test('signing out forgets the tokens, but not the device', async () => {
    const store = phoneStore();
    await store.writeSession(SIGNED_IN);
    await store.clearSession();
    await expect(store.readSession()).resolves.toBeUndefined();
    await expect(store.readDeviceId()).resolves.toBe(SIGNED_IN.deviceId);
  });

  test.each([
    ['not JSON', '{'],
    ['another format', JSON.stringify({ user: 'x' })],
    ['an id that is not one', JSON.stringify({ ...SIGNED_IN, deviceId: 'x' })],
  ])('a damaged entry (%s) means signing in again', async (_name, text) => {
    items.set('dawwen.session', text);
    items.set('dawwen.device', 'not an id');
    await expect(phoneStore().readSession()).resolves.toBeUndefined();
    await expect(phoneStore().readDeviceId()).resolves.toBeUndefined();
  });
});

describe('in a browser, next to the cookie of the API', () => {
  function memoryStorage() {
    const stored = new Map<string, string>();
    const storage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    } as Storage;
    return { stored, storage };
  }

  test('the refresh token is never written where scripts of the page can read it', async () => {
    const { stored, storage } = memoryStorage();
    const store = browserStore(storage);
    await store.writeSession(SIGNED_IN);
    expect([...stored.values()].join()).not.toContain(refreshToken);
    await expect(browserStore(storage).readSession()).resolves.toEqual(ids);
  });

  test('signing out forgets the session, but not the device', async () => {
    const { storage } = memoryStorage();
    const store = browserStore(storage);
    await store.writeSession(SIGNED_IN);
    await store.clearSession();
    await expect(store.readSession()).resolves.toBeUndefined();
    await expect(store.readDeviceId()).resolves.toBe(SIGNED_IN.deviceId);
  });

  test('a browser that refuses storage keeps working, signed out after a restart', async () => {
    const refusing = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    } as unknown as Storage;
    const store = browserStore(refusing);
    await store.writeSession(SIGNED_IN);
    await store.clearSession();
    await expect(store.readSession()).resolves.toBeUndefined();
    await expect(store.readDeviceId()).resolves.toBeUndefined();
    await expect(browserStore(undefined).readSession()).resolves.toBeUndefined();
  });
});
