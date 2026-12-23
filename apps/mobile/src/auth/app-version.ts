// SPDX-License-Identifier: AGPL-3.0-only
import Constants from 'expo-constants';

/** The version of this build, for the list of devices. */
export function versionOf(): { app_version?: string } {
  const version = Constants.expoConfig?.version;
  return version ? { app_version: version.slice(0, 40) } : {};
}
