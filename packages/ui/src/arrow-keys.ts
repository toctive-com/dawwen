// SPDX-License-Identifier: AGPL-3.0-only
// In a browser, one Tab reaches a group of tabs, choices or menu entries, and the arrows move inside it (WAI-ARIA).
import type { Direction } from '@dawwen/i18n';
import { Platform } from 'react-native';

// Only what this file needs: the types of a browser are not there, because phones run this package too.
interface Entry {
  contains: (other: unknown) => boolean;
  focus: () => void;
  click: () => void;
}
interface KeyEvent {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  preventDefault: () => void;
  target: unknown;
  currentTarget: { querySelectorAll: (selector: string) => Iterable<Entry> };
}

/** The entries that can be used. A menu's entries may also be values: `menuitemradio` and `menuitemcheckbox`. */
const selectorOf = (role: 'tab' | 'radio' | 'menuitem') =>
  (role === 'menuitem' ? ['menuitem', 'menuitemradio', 'menuitemcheckbox'] : [role])
    .map((one) => `[role="${one}"]:not([aria-disabled="true"])`)
    .join(', ');

/**
 * Props for the view around the group. `selects` also presses the entry that the arrow reaches. A menu, and a group
 * that is `isVertical` such as a list of choices, moves with up and down; the others with left and right.
 */
export function arrowKeys(
  role: 'tab' | 'radio' | 'menuitem',
  {
    direction,
    selects,
    isVertical = role === 'menuitem',
  }: { direction: Direction; selects: boolean; isVertical?: boolean },
): object {
  if (Platform.OS !== 'web') return {};
  const forward = isVertical ? 'ArrowDown' : direction === 'ltr' ? 'ArrowRight' : 'ArrowLeft';
  const back = isVertical ? 'ArrowUp' : direction === 'ltr' ? 'ArrowLeft' : 'ArrowRight';
  return {
    onKeyDown: (event: KeyEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return; // the browser goes back with Alt and an arrow
      const entries = [...event.currentTarget.querySelectorAll(selectorOf(role))];
      const at = entries.findIndex((entry) => entry.contains(event.target));
      const next = {
        [forward]: (at + 1) % entries.length,
        [back]: (at <= 0 ? entries.length : at) - 1,
        Home: 0,
        End: entries.length - 1,
        ' ': at, // react-native-web knows the space bar only for buttons
      }[event.key];
      const entry = next === undefined ? undefined : entries[next];
      if (!entry) return;
      event.preventDefault(); // the page would scroll
      entry.focus();
      if (selects || event.key === ' ') entry.click();
    },
  };
}

/** Tab stops only at the chosen one. Phones have no such rule, and a keyboard there needs to reach all of them. */
export const tabStop = (isSelected: boolean): { tabIndex?: 0 | -1 } =>
  Platform.OS === 'web' ? { tabIndex: isSelected ? 0 : -1 } : {};
