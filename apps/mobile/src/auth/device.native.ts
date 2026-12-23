// SPDX-License-Identifier: AGPL-3.0-only
import type { Locale } from '@dawwen/i18n';
import { Dimensions, Platform } from 'react-native';
import { versionOf } from './app-version';
import type { DeviceInput } from './types';

/** A screen at least this wide on its short side is a tablet. Only for the list of devices: layouts follow the window (D-100). */
const TABLET_DP = 600;

export function deviceOf(locale: Locale): DeviceInput {
  const { width, height } = Dimensions.get('screen');
  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    form_factor: Math.min(width, height) >= TABLET_DP ? 'tablet' : 'phone',
    locale,
    ...versionOf(),
  };
}
