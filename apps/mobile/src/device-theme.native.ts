// SPDX-License-Identifier: AGPL-3.0-only
import type { ThemeChoice } from '@dawwen/core';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Appearance, Platform } from 'react-native';

const isIos = Platform.OS === 'ios';
const contrastChanged = isIos ? 'darkerSystemColorsChanged' : 'highTextContrastChanged';
const readContrast = () =>
  isIos
    ? AccessibilityInfo.isDarkerSystemColorsEnabled()
    : AccessibilityInfo.isHighTextContrastEnabled();

export function useMoreContrast(): boolean {
  const [hasMore, setHasMore] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    const subscription = AccessibilityInfo.addEventListener(contrastChanged, (value) => {
      isCurrent = false;
      setHasMore(value);
    });
    // A change that arrives first is newer than this answer.
    readContrast().then(
      (value) => {
        if (isCurrent) setHasMore(value);
      },
      // A phone that cannot tell keeps the normal colours.
      () => undefined,
    );
    return () => {
      isCurrent = false;
      subscription.remove();
    };
  }, []);
  return hasMore;
}

/** A phone keeps the choice only while the app runs, until the setting of the user is synced (T0.5-07). */
export function readThemeChoice(): ThemeChoice {
  return 'system';
}

/** Keyboards, menus and dialogs of the system follow too. */
export function applyThemeChoice(choice: ThemeChoice): void {
  Appearance.setColorScheme(choice === 'system' ? 'auto' : choice);
}
