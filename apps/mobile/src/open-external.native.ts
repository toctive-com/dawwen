// SPDX-License-Identifier: AGPL-3.0-only
// The system browser opens the address; the app stays where it is (open-external.ts is the web's).
import * as Linking from 'expo-linking';

export function openExternal(url: string): void {
  void Linking.openURL(url);
}
