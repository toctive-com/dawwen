// SPDX-License-Identifier: AGPL-3.0-only
// Where a browser and the desktop app keep the accessibility choices of this device (prefs.ts). Phones use store.native.ts.

const KEY = 'dawwen.accessibility';

/** The stored text, or `null` when nothing was chosen or the browser refuses storage. */
export function readStoredPrefs(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeStoredPrefs(text: string): void {
  try {
    localStorage.setItem(KEY, text);
  } catch {
    // The choice then lasts until the page is closed.
  }
}
