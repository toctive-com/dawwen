// SPDX-License-Identifier: AGPL-3.0-only
import type { ExpoConfig } from 'expo/config';

/** Three variants that can be installed side by side (02-architecture §8.5). */
const VARIANTS = {
  development: { name: 'دوّن (dev)', suffix: '.dev' },
  preview: { name: 'دوّن (preview)', suffix: '.preview' },
  production: { name: 'دوّن', suffix: '' },
} as const;

function currentVariant() {
  const name = (process.env['APP_VARIANT'] as string | undefined) ?? 'development';
  if (!Object.hasOwn(VARIANTS, name)) {
    throw new Error(
      `APP_VARIANT must be one of ${Object.keys(VARIANTS).join(', ')}, not "${name}"`,
    );
  }
  return VARIANTS[name as keyof typeof VARIANTS];
}

const variant = currentVariant();
const bundleId = `com.toctive.dawwen${variant.suffix}`;

const config: ExpoConfig = {
  name: variant.name,
  slug: 'dawwen',
  version: '0.0.0',
  scheme: 'dawwen',
  // Phones and tablets rotate freely, and iPad multitasking stays available (02-architecture §1).
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: bundleId, supportsTablet: true, requireFullScreen: false },
  android: { package: bundleId },
  // Routes are dynamic and behind sign-in, so the web build is one page with a fallback to it.
  web: { bundler: 'metro', output: 'single' },
  plugins: ['expo-router'],
};

export default config;
