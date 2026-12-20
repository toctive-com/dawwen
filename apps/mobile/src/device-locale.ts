// SPDX-License-Identifier: AGPL-3.0-only
// The chosen language in a browser and on the desktop. Phones use device-locale.native.ts.
import { localeSchema } from '@dawwen/core';
import type { Locale } from '@dawwen/i18n';

/** Also read by public/first-paint.js. */
const KEY = 'dawwen.locale';

const parse = (value: string | null): Locale | undefined => localeSchema.safeParse(value).data;

/** The choice on this device, until the setting of the user is synced (T0.5-07). `undefined` before anyone chose. */
export function readLocaleChoice(): Locale | undefined {
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    // Some browsers refuse storage.
    return undefined;
  }
}

export function keepLocaleChoice(locale: Locale): void {
  try {
    localStorage.setItem(KEY, locale);
  } catch {
    // The choice then lasts until the page is closed.
  }
}

/** Calls back when the user chooses a language in another tab. */
export function onLocaleChoice(listener: (locale: Locale) => void): () => void {
  const read = ({ key, newValue }: StorageEvent) => {
    const locale = key === KEY ? parse(newValue) : undefined;
    if (locale) listener(locale);
  };
  window.addEventListener('storage', read);
  return () => {
    window.removeEventListener('storage', read);
  };
}
