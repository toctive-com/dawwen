// SPDX-License-Identifier: AGPL-3.0-only
// Opens an address outside the app in a new browser tab. Phones use open-external.native.ts.
// Not `Linking.openURL`: on the web expo-linking assigns `window.location`, which replaces the app in its own tab.
// `noopener` keeps the new page from reaching back into the app.
export function openExternal(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}
