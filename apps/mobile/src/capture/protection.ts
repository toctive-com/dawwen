// SPDX-License-Identifier: AGPL-3.0-only
// The iOS settings of the capture directory (02-architecture §9.1), from the app's own module in
// modules/capture-storage: excluded from backups, protection class `completeUntilFirstUserAuthentication`. expo-file-system
// sets neither. Android and builds without the module (Expo Go, tests) have nothing to set.
import { requireOptionalNativeModule } from 'expo';

interface CaptureStorageModule {
  /** Sets both on the directory and on the files already in it; new files take the directory's class. */
  protectDirectory(uri: string): void;
}

/**
 * Whether the settings are in place. A failure never stops the app from saving a capture: losing a recording is worse
 * than one more backup copy, and the next start tries again.
 */
export function protectCaptureDirectory(uri: string): boolean {
  const module = requireOptionalNativeModule<CaptureStorageModule>('DawwenCaptureStorage');
  if (!module) return false;
  try {
    module.protectDirectory(uri);
    return true;
  } catch (error) {
    console.warn('The capture directory keeps the default backup and protection settings', error);
    return false;
  }
}
