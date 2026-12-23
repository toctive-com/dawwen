// SPDX-License-Identifier: AGPL-3.0-only
// The desktop app keeps the session with its refresh token in the keychain of the system, through the commands of
// apps/desktop/src-tauri/src/keychain.rs (02-architecture §4.2). The web view keeps nothing on disk itself.
import { invoke } from '@tauri-apps/api/core';
import { deviceIdSchema, parseStored } from './stored';
import type { TokenStore } from './types';

type Name = 'session' | 'device';

export interface Keychain {
  read: (name: Name) => Promise<string | null>;
  write: (name: Name, value: string) => Promise<void>;
  remove: (name: Name) => Promise<void>;
}

const tauriKeychain: Keychain = {
  read: (name) => invoke<string | null>('keychain_read', { name }),
  write: (name, value) => invoke('keychain_write', { name, value }),
  remove: (name) => invoke('keychain_delete', { name }),
};

/**
 * Without a keychain, such as Linux without a Secret Service, the session stays in memory: the app works until the
 * window closes and then asks to sign in again. It never falls back to a file that other programs could read.
 */
export function createKeychainStore(keychain: Keychain = tauriKeychain): TokenStore {
  const memory = new Map<Name, string>();
  const read = (name: Name) => keychain.read(name).catch(() => memory.get(name) ?? null);
  const write = (name: Name, value: string) =>
    keychain.write(name, value).catch(() => {
      memory.set(name, value);
    });
  return {
    readSession: async () => parseStored(await read('session')),
    writeSession: async (session) => {
      await write('session', JSON.stringify(session));
      await write('device', session.deviceId);
    },
    clearSession: async () => {
      memory.delete('session');
      await keychain.remove('session').catch(() => undefined);
    },
    readDeviceId: async () => deviceIdSchema.safeParse(await read('device')).data,
  };
}
