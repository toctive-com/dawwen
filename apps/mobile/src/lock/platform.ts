// SPDX-License-Identifier: AGPL-3.0-only
// The desktop app asks the operating system to confirm its owner (Touch ID or the account password on macOS, Windows
// Hello or the account password on Windows, polkit on Linux) through apps/desktop/src-tauri/src/app_lock.rs, and keeps
// the lock record in the system keychain. A browser has no such prompt, so the web has no app lock (F0.4): it relies on
// the session and the browser profile. Phones use platform.native.ts.
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { AuthResult, Authenticator, LockStore } from './controller';

export interface DesktopBridge {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
}

const tauri: DesktopBridge = { invoke };

/** A browser, which has no app lock at all; the desktop app runs the same bundle. */
export const isBrowser = (): boolean => !isTauri();

/** Without a keychain (Linux without a Secret Service) the record lives in memory: a new start then locks. */
export function createLockStore(bridge: DesktopBridge = tauri): LockStore {
  if (!isTauri()) return { read: () => Promise.resolve(null), write: () => Promise.resolve() };
  let memory: string | null = null;
  return {
    read: () => bridge.invoke<string | null>('keychain_read', { name: 'lock' }).catch(() => memory),
    write: (value) =>
      bridge.invoke<void>('keychain_write', { name: 'lock', value }).catch(() => {
        memory = value;
      }),
  };
}

const RESULTS: ReadonlySet<string> = new Set(['success', 'cancelled', 'failed', 'unavailable']);

export function createAuthenticator(bridge: DesktopBridge = tauri): Authenticator {
  if (!isTauri()) {
    return {
      isAvailable: () => Promise.resolve(false),
      authenticate: () => Promise.resolve('unavailable'),
    };
  }
  return {
    // An error of the bridge reaches the controller, which then fails closed.
    isAvailable: () => bridge.invoke<boolean>('app_lock_available'),
    authenticate: async ({ reason }) => {
      const result = await bridge
        .invoke<string>('app_lock_authenticate', { reason })
        .catch(() => 'failed');
      return (RESULTS.has(result) ? result : 'failed') as AuthResult;
    },
  };
}
