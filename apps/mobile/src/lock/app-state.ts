// SPDX-License-Identifier: AGPL-3.0-only
// The desktop window leaves the screen when it is minimised or hidden, and counts as in the background while another
// app has the focus: the timer then runs, but the window stays visible. A browser has no app lock (F0.4).
import { isTauri } from '@tauri-apps/api/core';
import type { LockController } from './controller';

export function followAppState(
  lock: LockController,
  target: Window | undefined = globalThis.window,
): () => void {
  if (!target || !isTauri()) return () => undefined;
  const document = target.document;
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') lock.backgrounded();
    else if (document.hasFocus()) lock.resumed();
  };
  const onBlur = () => {
    lock.backgrounded({ isCovered: false });
  };
  const onFocus = () => {
    lock.resumed();
  };
  document.addEventListener('visibilitychange', onVisibility);
  target.addEventListener('blur', onBlur);
  target.addEventListener('focus', onFocus);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    target.removeEventListener('blur', onBlur);
    target.removeEventListener('focus', onFocus);
  };
}
