// SPDX-License-Identifier: AGPL-3.0-only
// A phone has no `localStorage`: the accessibility choices of this device wait in a small file of the app's documents
// directory, read at once when the app starts so the first screen already has them (prefs.ts).
import { File, Paths } from 'expo-file-system';

const file = () => new File(Paths.document, 'dawwen-accessibility.json');

export function readStoredPrefs(): string | null {
  try {
    const kept = file();
    return kept.exists ? kept.textSync() : null;
  } catch {
    return null;
  }
}

export function writeStoredPrefs(text: string): void {
  try {
    file().writeSync(text);
  } catch {
    // The choice then lasts until the app is closed.
  }
}
