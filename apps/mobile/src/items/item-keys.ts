// SPDX-License-Identifier: AGPL-3.0-only
// The keys of the item screen on web and desktop (`ITEM_KEYS`, E4 F4.2 Behaviors 7 and 8). Until the shortcut registry
// of F4.7 (T4.7-15) listens to the keys, this file does, as `switch-keys.ts` does for the workspaces; the registry adopts
// `ITEM_KEYS` as they are.
import type { ShortcutPlace } from '@dawwen/ui';
import { type ItemKeyAction, itemKeyActionOf } from './item-model';
import { browserPlatform, isMacKeyboard } from '../workspaces/switch-keys';

/**
 * A menu, a dialog or a sheet above the screen: react-native-web marks each open `Modal` so. The sheet and the overlay
 * of the item are modal too, but the keys are theirs.
 */
const MODAL = '[aria-modal="true"]:not([data-item-container])';

/**
 * Listens to the keys on the page. `onAction` returns whether it used the key: then the browser does nothing more with
 * it. While a menu or a window is open above the screen, the keys are its own: `Esc` closes the menu, not the item.
 * Returns the function that stops listening.
 */
export function listenForItemKeys({
  place,
  onAction,
}: {
  place: ShortcutPlace;
  onAction: (action: ItemKeyAction) => boolean;
}): () => void {
  const isMac = isMacKeyboard(browserPlatform());
  const listener = (event: KeyboardEvent) => {
    if (document.querySelector(MODAL)) return;
    const action = itemKeyActionOf(event, { place, isMac });
    if (action && onAction(action)) event.preventDefault();
  };
  document.addEventListener('keydown', listener);
  return () => {
    document.removeEventListener('keydown', listener);
  };
}
