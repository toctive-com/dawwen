// SPDX-License-Identifier: AGPL-3.0-only
// Compares a pressed key with a shortcut. The registry of F4.7 (T4.7-15) owns the shortcuts and listens to the keys.

type Letter =
  | ('A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M')
  | ('N' | 'O' | 'P' | 'Q' | 'R' | 'S' | 'T' | 'U' | 'V' | 'W' | 'X' | 'Y' | 'Z');
type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/**
 * A place on the keyboard (`KeyboardEvent.code`) and not the letter on it: in the Arabic layout the key of K gives «ن»,
 * and the shortcut still has to work.
 */
export type KeyCode =
  | `Key${Letter}`
  | `Digit${Digit}`
  | `F${Exclude<Digit, 0>}`
  | `F1${0 | 1 | 2}`
  | `Arrow${'Up' | 'Down' | 'Left' | 'Right'}`
  | `Bracket${'Left' | 'Right'}`
  | `Page${'Up' | 'Down'}`
  | ('Comma' | 'Period' | 'Slash' | 'Semicolon' | 'Quote' | 'Backquote' | 'Backslash')
  | ('Minus' | 'Equal' | 'Enter' | 'Escape' | 'Space' | 'Tab' | 'Backspace' | 'Delete')
  | ('Home' | 'End');

export type ShortcutPlace = 'web' | 'desktop';

export interface KeyBinding {
  code: KeyCode;
  /** Cmd on a Mac, Ctrl elsewhere. */
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  /**
   * Whether it works in a field with text. Without this: Escape and what has `mod`. Turn it off for what the field does
   * itself, such as undo.
   */
  whileWriting?: boolean;
  on: readonly ShortcutPlace[];
}

/** What is read of a `KeyboardEvent`. The types of a browser are not there, because phones run this package too. */
export interface PressedKey {
  code: string;
  key: string;
  /** Safari ends a word of an input method before it reports the key, and then only this is still 229. */
  keyCode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  /** Something inside the page has used the key, such as the arrows in `Tabs`. */
  defaultPrevented: boolean;
  target: unknown;
  getModifierState: (key: 'AltGraph') => boolean;
}

const WRITING =
  'input:not([type="checkbox"], [type="radio"], [type="button"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Enter and the space bar press these. */
const PRESSABLE =
  'button, a[href], summary, select, input, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], [role="menuitem"], [role="option"]';

function isIn(target: unknown, selector: string): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null;
  return Boolean(element?.closest?.(selector));
}

/** The number block has codes of its own. Without Num Lock its keys move the cursor and are no digits. */
function codeOf({ code, key }: PressedKey): string {
  if (code === 'NumpadEnter') return 'Enter';
  return /^Numpad\d$/.test(code) && /^\p{Nd}$/u.test(key) ? code.replace('Numpad', 'Digit') : code;
}

/** Whether the key is this shortcut. Other modifiers than those of the shortcut must be up. */
export function matchesKeys(
  event: PressedKey,
  binding: KeyBinding,
  { place, isMac }: { place: ShortcutPlace; isMac: boolean },
): boolean {
  const { code, mod = false, shift = false, alt = false, on } = binding;
  const { whileWriting = mod || code === 'Escape' } = binding;
  const presses = !mod && (code === 'Enter' || code === 'Space');
  return (
    on.includes(place) &&
    codeOf(event) === code &&
    (isMac ? event.metaKey : event.ctrlKey) === mod &&
    !(isMac ? event.ctrlKey : event.metaKey) &&
    event.shiftKey === shift &&
    event.altKey === alt &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    !event.defaultPrevented &&
    // Windows reports AltGr as Ctrl and Alt, and people write characters with it.
    !event.getModifierState('AltGraph') &&
    (whileWriting || !isIn(event.target, WRITING)) &&
    !(presses && isIn(event.target, PRESSABLE))
  );
}

/** For example `Mod+Shift+KeyN`. Two shortcuts with the same text are in conflict where both work. */
export const keysText = ({ code, mod, shift, alt }: Omit<KeyBinding, 'on'>): KeysText =>
  `${mod ? 'Mod+' : ''}${alt ? 'Alt+' : ''}${shift ? 'Shift+' : ''}${code}`;
type KeysText = `${'Mod+' | ''}${'Alt+' | ''}${'Shift+' | ''}${KeyCode}`;

/**
 * Keys that a browser keeps, on at least one system: the page does not get them or cannot stop what they do.
 * A key with Ctrl on every system stands here as `Mod`, because a shortcut cannot ask for Ctrl on a Mac.
 * Read on 2026-12-20 in the source of both browsers; docs/design-system.md has the files. Other keys of a browser, such
 * as Ctrl+1…9, go to the page first. Safari publishes no list.
 */
const KEPT_BY_BROWSERS = new Set<KeysText>([
  'Mod+KeyN', // new window
  'Mod+KeyT', // new tab
  'Mod+KeyW', // close the tab
  'Mod+KeyQ', // quit
  'Mod+Shift+KeyN', // Chromium: incognito window
  'Mod+Shift+KeyT', // Chromium: open the closed tab again
  'Mod+Shift+KeyW', // close the window
  'Mod+Shift+KeyP', // Firefox: private window
  'Mod+Shift+KeyQ', // Firefox on Windows: quit
  'Mod+Alt+KeyW', // Firefox on a Mac: close all windows
  'Mod+Tab', // Chromium: next tab
  'Mod+Shift+Tab',
  'Mod+PageUp',
  'Mod+PageDown',
  'Mod+Alt+ArrowLeft', // Chromium on a Mac: previous and next tab
  'Mod+Alt+ArrowRight',
  'Mod+Shift+BracketLeft',
  'Mod+Shift+BracketRight',
  'Mod+F4', // Chromium: close the tab
  'Alt+F4', // close the window
]);

export const isKeptByBrowsers = (binding: KeyBinding): boolean =>
  binding.on.includes('web') && KEPT_BY_BROWSERS.has(keysText(binding));
