// SPDX-License-Identifier: AGPL-3.0-only
// A browser keeps no token: the refresh token is the HttpOnly cookie `__Host-dawwen_rt` of the API, and the access token
// lives in memory. Here are only the ids, which say that this browser has a session to refresh. The desktop app runs the
// same bundle and uses its keychain (keychain-store.ts). Phones use token-store.native.ts.
import { isTauri } from '@tauri-apps/api/core';
import { createKeychainStore } from './keychain-store';
import { deviceIdSchema, parseStored } from './stored';
import type { StoredSession, TokenStore } from './types';

const SESSION = 'dawwen.session';
const DEVICE = 'dawwen.device';

/** `cookie`: the API keeps the refresh token. `body`: the desktop app sends it from its keychain. */
export const tokenMode = (): 'cookie' | 'body' => (isTauri() ? 'body' : 'cookie');

export function createTokenStore(): TokenStore {
  return isTauri() ? createKeychainStore() : createBrowserStore();
}

export function createBrowserStore(storage: Storage | undefined = browserStorage()): TokenStore {
  const read = (key: string) => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const write = (key: string, value: string | undefined) => {
    try {
      if (value === undefined) storage?.removeItem(key);
      else storage?.setItem(key, value);
    } catch {
      // Some browsers refuse storage. The session then lasts until the page is closed.
    }
  };
  return {
    readSession: () => Promise.resolve(parseStored(read(SESSION))),
    writeSession: ({ refreshToken: _never, ...ids }: StoredSession) => {
      // A refresh token never belongs in storage that every script of the page can read.
      write(SESSION, JSON.stringify(ids));
      write(DEVICE, ids.deviceId);
      return Promise.resolve();
    },
    clearSession: () => {
      write(SESSION, undefined);
      return Promise.resolve();
    },
    readDeviceId: () => Promise.resolve(deviceIdSchema.safeParse(read(DEVICE)).data),
  };
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
