// SPDX-License-Identifier: AGPL-3.0-only
// Where a browser and the desktop app keep the language that the server has not confirmed yet (device-language.ts).
// Phones use unsent-locale.native.ts.

export interface UnsentLocaleStore {
  read: () => string | null;
  /** `null` removes it. */
  write: (value: string | null) => void;
}

export function unsentLocaleStore(deviceId: string): UnsentLocaleStore {
  const key = `dawwen.unsent-device-locale.${deviceId}`;
  return {
    read: () => localStorage.getItem(key),
    write: (value) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    },
  };
}
