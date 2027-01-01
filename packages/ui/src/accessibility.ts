// SPDX-License-Identifier: AGPL-3.0-only
// What the device says about the needs of the user.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { useMotionChoice } from './theme.js';

type Setting = 'reduceMotion' | 'screenReader';

const read: Record<Setting, () => Promise<boolean>> = {
  reduceMotion: () => AccessibilityInfo.isReduceMotionEnabled(),
  screenReader: () => AccessibilityInfo.isScreenReaderEnabled(),
};

// The types of a browser are not here, because phones run this package too.
const browser = globalThis as { matchMedia?: (query: string) => { matches: boolean } };

/**
 * What is known at once. In a browser, a window that starts to fade and then hears that it must not would never get
 * ready: react-native-web waits for the end of the fade before it calls it a dialog, listens to Esc and keeps the focus.
 */
const atFirst = (setting: Setting) =>
  setting === 'reduceMotion' &&
  Platform.OS === 'web' &&
  browser.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

function useSetting(setting: Setting): boolean {
  const [isOn, setOn] = useState(() => atFirst(setting));
  useEffect(() => {
    // No browser tells whether a screen reader runs. react-native-web answers "yes" for everybody.
    if (setting === 'screenReader' && Platform.OS === 'web') return undefined;
    let isCurrent = true;
    void read[setting]().then((value) => {
      if (isCurrent) setOn(value);
    });
    const listener = AccessibilityInfo.addEventListener(`${setting}Changed`, setOn);
    return () => {
      isCurrent = false;
      listener.remove();
    };
  }, [setting]);
  return isOn;
}

/** Pass it to `motionDuration()`. The choice in the app's settings comes first, then the device's (T0.9-14). */
export function useReducedMotion(): boolean {
  const device = useSetting('reduceMotion');
  return useMotionChoice() ?? device;
}

/** Always `false` in browsers and in the desktop app, which cannot know it. */
export const useScreenReader = () => useSetting('screenReader');

/** Says a new text on phones. In browsers, `role="alert"` and `aria-live` do it. */
export function announce(text: string): void {
  if (Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(text);
}

/** `aria-expanded` and, in a browser, `aria-haspopup` of a button that opens a panel. */
export const opensProps = (opens: boolean | undefined): object =>
  opens === undefined
    ? {}
    : { 'aria-expanded': opens, ...(Platform.OS === 'web' && { 'aria-haspopup': 'dialog' }) };
