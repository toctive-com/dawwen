// SPDX-License-Identifier: AGPL-3.0-only
// Whether the quick-capture sheet is open (E1 F1.3 "Quick-capture sheet"). One sheet serves every entry point: the "+"
// of Inbox and Today, the empty state that offers to write, the link dawwen://capture/text and, when they land, the
// keyboard icon of the recording overlay (F1.1) and the capture-menu chevron (D-075). They call `openQuickCapture`, so
// none of them needs to be inside the sheet's part of the tree.
import { useSyncExternalStore } from 'react';

let isOpen = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (isOpen === next) return;
  isOpen = next;
  for (const listener of listeners) listener();
}

/** Opens the sheet with what was written last, if it was not saved. */
export const openQuickCapture = (): void => {
  set(true);
};

export const closeQuickCapture = (): void => {
  set(false);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => isOpen;

export const useIsQuickCaptureOpen = (): boolean =>
  useSyncExternalStore(subscribe, snapshot, snapshot);
