// SPDX-License-Identifier: AGPL-3.0-only
// The theme in a browser and on the desktop. Phones use device-theme.native.ts.
import { type ThemeChoice, themeSchema } from '@dawwen/core/enums';
import { useSyncExternalStore } from 'react';

/** Also read by public/first-paint.js. */
const KEY = 'dawwen.theme';
const MORE_CONTRAST = '(prefers-contrast: more)';

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(MORE_CONTRAST);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function useMoreContrast(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(MORE_CONTRAST).matches);
}

/** The last choice on this device, for the first paint; signed in on the web, `user_settings.theme` replaces it. */
export function readThemeChoice(): ThemeChoice {
  try {
    return themeSchema.catch('system').parse(localStorage.getItem(KEY));
  } catch {
    // Some browsers refuse storage.
    return 'system';
  }
}

export function applyThemeChoice(choice: ThemeChoice): void {
  // The variables of tokens.css follow this attribute.
  if (choice === 'system') delete document.documentElement.dataset['theme'];
  else document.documentElement.dataset['theme'] = choice;
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // The choice then lasts until the page is closed.
  }
}
