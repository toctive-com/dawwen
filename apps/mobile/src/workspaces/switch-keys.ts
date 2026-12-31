// SPDX-License-Identifier: AGPL-3.0-only
// The keyboard switch of F4.1 Behavior 5 (web and desktop): Ctrl/Cmd+0 shows the portfolio, Ctrl/Cmd+1…9 the
// workspaces in the order of the switcher. Until the registry of F4.7 (T4.7-15) listens to the keys, this file does; the
// registry adopts `SWITCH_KEYS` as they are. The header loads it with `import()`, so the first route does not carry it.
import { type ActiveScope, PORTFOLIO_SCOPE } from '@dawwen/core';
import { type KeyBinding, matchesKeys, type PressedKey, type ShortcutPlace } from '@dawwen/ui';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
type Digit = (typeof DIGITS)[number];

/** `Mod+Digit0` to `Mod+Digit9`. With Mod they also work in a text field (`matchesKeys`). */
export const SWITCH_KEYS: readonly { digit: Digit; binding: KeyBinding }[] = DIGITS.map(
  (digit) => ({
    digit,
    binding: { code: `Digit${digit}`, mod: true, on: ['web', 'desktop'] },
  }),
);

/** The scope of a digit: 0 is the portfolio, 1…9 the workspace at that place of the switcher, if there is one. */
export function scopeOfDigit(
  digit: number,
  workspaceIds: readonly string[],
): ActiveScope | undefined {
  if (digit === 0) return PORTFOLIO_SCOPE;
  const id = workspaceIds[digit - 1];
  return id === undefined ? undefined : { kind: 'workspace', id };
}

/** The digit of a pressed shortcut, if it is one of these. */
export function digitOf(
  event: PressedKey,
  where: { place: ShortcutPlace; isMac: boolean },
): Digit | undefined {
  return SWITCH_KEYS.find(({ binding }) => matchesKeys(event, binding, where))?.digit;
}

/** Whether the keyboard has Cmd (a Mac, an iPad) rather than Ctrl. */
export function isMacKeyboard(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** What a row of the switcher shows for its shortcut: «⌘1» on a Mac, «Ctrl+1» elsewhere. */
export const keysLabel = (digit: number, isMac: boolean): string =>
  isMac ? `⌘${digit}` : `Ctrl+${digit}`;

/** The text of each digit's shortcut on this keyboard; nothing past 9. */
export function keysOfThisKeyboard(): (digit: number) => string | undefined {
  const isMac = isMacKeyboard(browserPlatform());
  return (digit) =>
    Number.isInteger(digit) && digit >= 0 && digit <= 9 ? keysLabel(digit, isMac) : undefined;
}

/** The platform as the browser says it. Chromium has `userAgentData`; the others still fill `platform`. */
export function browserPlatform(): string {
  if (typeof navigator === 'undefined') return '';
  const data = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  return data?.platform || navigator.platform;
}

/**
 * Listens to the keys on the page and switches. A shortcut with no workspace at its place does nothing and leaves the key
 * to the browser. Two headers on the page (one above the tabs) do not switch twice: the first one takes the key, and
 * `matchesKeys` skips a key that is taken. Returns the function that stops listening.
 */
export function listenForSwitchKeys({
  place,
  workspaceIds,
  onSwitch,
}: {
  place: ShortcutPlace;
  /** The workspaces of the switcher at the moment of the key, in its order. */
  workspaceIds: () => readonly string[];
  onSwitch: (scope: ActiveScope) => void;
}): () => void {
  const isMac = isMacKeyboard(browserPlatform());
  const listener = (event: KeyboardEvent) => {
    const digit = digitOf(event, { place, isMac });
    if (digit === undefined) return;
    const scope = scopeOfDigit(digit, workspaceIds());
    if (!scope) return;
    event.preventDefault();
    onSwitch(scope);
  };
  // The capture phase: the TextInput of react-native-web stops every keydown at the root of React, so a listener that
  // waits for the key to bubble up to `document` never hears it from a text field, where `matchesKeys` lets Mod work.
  document.addEventListener('keydown', listener, { capture: true });
  return () => {
    document.removeEventListener('keydown', listener, { capture: true });
  };
}
