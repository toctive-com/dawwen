// SPDX-License-Identifier: AGPL-3.0-only
// The direction in a browser and on the desktop. Phones use page-direction.native.ts.
import type { I18n } from '@dawwen/i18n';

/** Dialogs are outside the root of the app and follow the page. Screen readers choose the voice by `lang`. */
export function applyToPage({ direction, locale }: Pick<I18n, 'direction' | 'locale'>): void {
  document.documentElement.dir = direction;
  document.documentElement.lang = locale;
}
