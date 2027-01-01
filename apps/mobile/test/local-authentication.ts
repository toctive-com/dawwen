// SPDX-License-Identifier: AGPL-3.0-only
// expo-local-authentication without a device. By default the device has no screen lock, so the app lock stays off and
// other test files see the screens at once; test/app-lock.test.tsx sets a passcode and answers the prompt.
export enum SecurityLevel {
  NONE = 0,
  SECRET = 1,
  BIOMETRIC_WEAK = 2,
  BIOMETRIC_STRONG = 3,
}

export const getEnrolledLevelAsync = jest.fn(() => Promise.resolve(SecurityLevel.NONE));
export const authenticateAsync = jest.fn(() =>
  Promise.resolve({ success: false, error: 'not_available' } as
    { success: true } | { success: false; error: string }),
);
