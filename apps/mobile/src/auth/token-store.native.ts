// SPDX-License-Identifier: AGPL-3.0-only
// The phone keeps the refresh token in the Keychain (iOS) or the Keystore (Android) through expo-secure-store
// (02-architecture §4.2). It stays on this device: no backup and no other phone gets it.
import * as SecureStore from 'expo-secure-store';
import { deviceIdSchema, parseStored } from './stored';
import type { TokenStore } from './types';

const SESSION = 'dawwen.session';
const DEVICE = 'dawwen.device';

/** `body`: the app sends the refresh token itself. */
export const tokenMode = (): 'cookie' | 'body' => 'body';

/** Readable after the first unlock, so a refresh in the background works; never copied to another device. */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export function createTokenStore(): TokenStore {
  return {
    readSession: async () => parseStored(await SecureStore.getItemAsync(SESSION, OPTIONS)),
    writeSession: async (session) => {
      await SecureStore.setItemAsync(SESSION, JSON.stringify(session), OPTIONS);
      await SecureStore.setItemAsync(DEVICE, session.deviceId, OPTIONS);
    },
    clearSession: () => SecureStore.deleteItemAsync(SESSION, OPTIONS),
    readDeviceId: async () =>
      deviceIdSchema.safeParse(await SecureStore.getItemAsync(DEVICE, OPTIONS)).data,
  };
}
