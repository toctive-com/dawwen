// SPDX-License-Identifier: AGPL-3.0-only
import { parseEnv } from '@dawwen/core';
import type { ExpoConfig } from 'expo/config';
import { envSchema } from './src/env.ts';

/** Three variants that can be installed side by side (02-architecture §8.5). */
const VARIANTS = {
  development: { name: 'دوّن (dev)', suffix: '.dev' },
  preview: { name: 'دوّن (preview)', suffix: '.preview' },
  production: { name: 'دوّن', suffix: '' },
} as const;

const variant = VARIANTS[parseEnv(envSchema, process.env).APP_VARIANT];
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
