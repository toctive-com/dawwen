// SPDX-License-Identifier: AGPL-3.0-only
// What a sign-in says about this device, for the Devices screen (F0.4). Phones use device.native.ts.
import type { Locale } from '@dawwen/i18n';
import { versionOf } from './app-version';
import type { DeviceInput } from './types';

export function deviceOf(locale: Locale): DeviceInput {
  return { platform: 'web', form_factor: 'web', locale, ...versionOf() };
}
