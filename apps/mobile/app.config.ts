// SPDX-License-Identifier: AGPL-3.0-only
import { APP_HOST, appLinkPaths, destinations, parseEnv } from '@dawwen/core';
import type { ExpoConfig } from 'expo/config';
import { envSchema } from './src/env.ts';

/** Three variants that can be installed side by side (02-architecture §8.5). */
const VARIANTS = {
  development: { name: 'دوّن (dev)', suffix: '.dev' },
  preview: { name: 'دوّن (preview)', suffix: '.preview' },
  production: { name: 'دوّن', suffix: '' },
} as const;

const WEIGHTS = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold' };
const font = (name: string, directory: string) =>
  Object.entries(WEIGHTS).map(([weight, style]) => ({
    weight: Number(weight),
    path: `./node_modules/@expo-google-fonts/${directory}/${weight}${style}/${name}_${weight}${style}.ttf`,
  }));
const LATIN = font('IBMPlexSans', 'ibm-plex-sans');
const ARABIC = font('IBMPlexSansArabic', 'ibm-plex-sans-arabic');

const variantName = parseEnv(envSchema, process.env).APP_VARIANT;
const variant = VARIANTS[variantName];
const bundleId = `com.toctive.dawwen${variant.suffix}`;

/**
 * App links (D-014, E4 F4.7 Behavior 2): the paths of the route registry open the app instead of the browser. Only the
 * production app claims the domain; infra/web/well-known names it (`pnpm route-map` writes the iOS paths there).
 */
const LINK_PATHS = appLinkPaths(destinations());
const appLinks = variant === VARIANTS.production;

const config: ExpoConfig = {
  name: variant.name,
  slug: 'dawwen',
  version: '0.0.0',
  scheme: 'dawwen',
  // Phones and tablets rotate freely, and iPad multitasking stays available (02-architecture §1).
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: bundleId,
    supportsTablet: true,
    requireFullScreen: false,
    ...(appLinks && { associatedDomains: [`applinks:${APP_HOST}`] }),
  },
  android: {
    package: bundleId,
    // Notes and recordings must not end up in a Google backup (02-architecture §9.1).
    allowBackup: false,
    // The template asks for these. Debug builds add SYSTEM_ALERT_WINDOW again, for the menu of React Native.
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
      // A city is all "use my location" needs (D-042): coarse location only, never the precise one.
      'android.permission.ACCESS_FINE_LOCATION',
    ],
    ...(appLinks && {
      intentFilters: [
        {
          action: 'VIEW',
          // Android checks assetlinks.json on the domain at install time.
          autoVerify: true,
          data: LINK_PATHS.map((path) =>
            path.endsWith('/*')
              ? { scheme: 'https', host: APP_HOST, pathPrefix: path.slice(0, -1) }
              : { scheme: 'https', host: APP_HOST, path },
          ),
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    }),
  },
  // Routes are dynamic and behind sign-in, so the web build is one page with a fallback to it.
  web: { bundler: 'metro', output: 'single' },
  // The web export puts a module that several routes share into a chunk for just those routes, not into one chunk
  // that every page loads (06-quality §5, docs/dev-setup.md "Performance budgets"). Expo falls back to that one chunk
  // when a worker in the bundle loads code with `import()`: see POWERSYNC_FOR_METRO in metro/first-route.ts.
  experiments: { chunking: { mode: 'granular' } },
  // Read by src/variant.ts: checks for development and preview builds stay out of production.
  extra: { variant: variantName },
  plugins: [
    'expo-router',
    './plugins/keep-open.ts',
    // The app lock (D-045): Face ID needs a reason on iOS, and the app switcher of Android must not show a note.
    [
      'expo-local-authentication',
      {
        faceIDPermission: 'دوّن يستخدم Face ID لفتح التطبيق. Dawwen uses Face ID to unlock the app.',
      },
    ],
    './plugins/private-recents.ts',
    // The app-icon badge of the notification inbox (T4.3-09). Without remote notifications for now: a free Apple account
    // cannot sign `aps-environment` (SPIKE-10 rule 10). The pushes of T4.3-22 turn it on with the paid account.
    ['expo-notifications', { enableRemoteNotifications: false }],
    // "Use my location" for the city (E5 F5.6, D-042): while the app is open, approximate, turned into a city on the
    // device. No background location, no motion, never a request for full accuracy.
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Dawwen turns your location into the nearest city on this device, for prayer times. Only the city is saved.',
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        locationFullAccuracyPermission: false,
        motionUsagePermission: false,
        isIosReducedAccuracyByDefault: true,
      },
    ],
    // The address that opens the app with the code of a computer.
    ['expo-dev-client', { addGeneratedScheme: variant === VARIANTS.development }],
    [
      'expo-font',
      {
        // Both systems then choose the file by `fontWeight`. iOS reads the names from the files.
        android: {
          fonts: [
            { fontFamily: 'IBM Plex Sans', fontDefinitions: LATIN },
            { fontFamily: 'IBM Plex Sans Arabic', fontDefinitions: ARABIC },
          ],
        },
        ios: { fonts: [...LATIN, ...ARABIC].map(({ path }) => path) },
      },
    ],
  ],
};

export default config;
