// SPDX-License-Identifier: AGPL-3.0-only
// The phone confirms its owner with Face ID, Touch ID, a fingerprint or the device passcode (expo-local-authentication),
// and keeps the lock record in the Keychain (iOS) or the Keystore (Android) through expo-secure-store.
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import type { AuthResult, Authenticator, LockStore } from './controller';

const KEY = 'dawwen.lock';

export const isBrowser = (): boolean => false;

/** Like the session: readable after the first unlock since boot, never copied to another device or a backup. */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export function createLockStore(): LockStore {
  return {
    read: () => SecureStore.getItemAsync(KEY, OPTIONS),
    write: (value) => SecureStore.setItemAsync(KEY, value, OPTIONS),
  };
}

/** Cancelled by the owner or by the system (a call, the app left the screen): the lock screen offers to try again. */
const CANCELLED: ReadonlySet<LocalAuthentication.LocalAuthenticationError> = new Set([
  'user_cancel',
  'app_cancel',
  'system_cancel',
  'user_fallback',
]);
/**
 * The device may have no screen lock any more (Android reports a removed one as `not_enrolled`). The controller asks
 * `isAvailable` again before it believes it, because these also cover a busy or missing sensor.
 */
const UNAVAILABLE: ReadonlySet<LocalAuthentication.LocalAuthenticationError> = new Set([
  'not_available',
  'not_enrolled',
  'passcode_not_set',
]);

export function resultOf(result: LocalAuthentication.LocalAuthenticationResult): AuthResult {
  if (result.success) return 'success';
  if (CANCELLED.has(result.error)) return 'cancelled';
  if (UNAVAILABLE.has(result.error)) return 'unavailable';
  return 'failed';
}

export function createAuthenticator(): Authenticator {
  return {
    // A device passcode is enough: biometrics are offered on top when they are enrolled.
    isAvailable: async () =>
      (await LocalAuthentication.getEnrolledLevelAsync()) !==
      LocalAuthentication.SecurityLevel.NONE,
    authenticate: async ({ reason, cancel }) =>
      resultOf(
        await LocalAuthentication.authenticateAsync({
          promptMessage: reason,
          cancelLabel: cancel,
          // The device passcode stays the fallback for a face or finger that is not recognised.
          disableDeviceFallback: false,
          requireConfirmation: false,
        }),
      ),
  };
}
