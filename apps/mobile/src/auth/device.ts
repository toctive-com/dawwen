// SPDX-License-Identifier: AGPL-3.0-only
// What a sign-in says about this device, for the Devices screen (F0.4). Phones use device.native.ts.
import type { Locale } from '@dawwen/i18n';
import { isTauri } from '@tauri-apps/api/core';
import { versionOf } from './app-version';
import type { DeviceInput } from './types';

export function deviceOf(locale: Locale): DeviceInput {
  if (!isTauri()) return { platform: 'web', form_factor: 'web', locale, ...versionOf() };
  return {
    platform: systemOf(globalThis.navigator?.userAgent ?? ''),
    form_factor: 'desktop',
    locale,
    ...versionOf(),
  };
}

/** The web views of Tauri name their system in the user agent. */
export function systemOf(userAgent: string): 'macos' | 'windows' | 'linux' {
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'macos';
  if (/Windows/.test(userAgent)) return 'windows';
  return 'linux';
}
