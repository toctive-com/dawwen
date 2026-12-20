// SPDX-License-Identifier: AGPL-3.0-only
import { AndroidConfig, type ConfigPlugin, withAndroidManifest } from 'expo/config-plugins';

const KEY = 'android:configChanges';

/**
 * Android closes the screen and opens it again when the density or the size of the letters changes, for example when a
 * phone is unfolded. What somebody typed is then lost (docs/spikes/SPIKE-16.md). Expo asks to keep the screen only for
 * other changes, such as a new size.
 */
const withKeepOpen: ConfigPlugin = (config) =>
  withAndroidManifest(config, (next) => {
    const { $: activity } = AndroidConfig.Manifest.getMainActivityOrThrow(next.modResults);
    const changes = new Set([...(activity[KEY]?.split('|') ?? []), 'density', 'fontScale']);
    activity[KEY] = [...changes].join('|');
    return next;
  });

export default withKeepOpen;
