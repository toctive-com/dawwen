// SPDX-License-Identifier: AGPL-3.0-only
import Constants from 'expo-constants';

/**
 * Whether this is a development or a preview build (app.config.ts), which may show checks that production never does.
 * Unlike `__DEV__`, it holds for a preview build too, which runs alone like the app of a store. A build that does not
 * say counts as production.
 */
export function isTestBuild(): boolean {
  const variant: unknown = Constants.expoConfig?.extra?.variant;
  return variant === 'development' || variant === 'preview';
}
