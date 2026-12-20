// SPDX-License-Identifier: AGPL-3.0-only
import type { Locale } from '@dawwen/i18n';

/** A phone keeps the choice only while the app runs, until the setting of the user is synced (T0.5-07). */
export function readLocaleChoice(): Locale | undefined {
  return undefined;
}

export function keepLocaleChoice(): void {
  // See above.
}

export function onLocaleChoice(): () => void {
  return () => undefined;
}
