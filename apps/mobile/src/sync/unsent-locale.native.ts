// SPDX-License-Identifier: AGPL-3.0-only
// A phone has no `localStorage`: the language that the server has not confirmed yet waits in a small file of the app's
// documents directory, so that it is sent again after the app was closed (device-language.ts).
import { File, Paths } from 'expo-file-system';
import type { UnsentLocaleStore } from './unsent-locale';

export type { UnsentLocaleStore } from './unsent-locale';

export function unsentLocaleStore(deviceId: string): UnsentLocaleStore {
  const file = () => new File(Paths.document, `dawwen-unsent-device-locale-${deviceId}`);
  return {
    read: () => {
      const kept = file();
      return kept.exists ? kept.textSync() : null;
    },
    write: (value) => {
      const kept = file();
      if (value !== null) kept.writeSync(value);
      else if (kept.exists) kept.delete();
    },
  };
}
