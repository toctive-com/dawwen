// SPDX-License-Identifier: AGPL-3.0-only
// A phone tells the lock when the app leaves the screen. iOS takes the picture of the app switcher while the app is
// `inactive`, so the cover goes up then; the timer starts in the `background`.
import { AppState } from 'react-native';
import type { LockController } from './controller';

export function followAppState(lock: LockController): () => void {
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') lock.resumed();
    else if (state === 'background') lock.backgrounded();
    else lock.covered();
  });
  return () => subscription.remove();
}
