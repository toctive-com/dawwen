// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from 'node:url';
import preset from 'jest-expo/jest-preset.js';

// Jest runs CommonJS, so the `import()` of a part that loads later has to become a `require`.
const SCRIPTS = '\\.[jt]sx?$';
const [babelJest, options] = preset.transform[SCRIPTS];
const plugins = [
  ...(options.plugins ?? []),
  fileURLToPath(import.meta.resolve('@babel/plugin-transform-dynamic-import')),
];

export default {
  preset: 'jest-expo',
  transform: { [SCRIPTS]: [babelJest, { ...options, plugins }] },
  // The first test that shows a list row also compiles the libraries for gestures.
  testTimeout: 60_000,
  setupFiles: ['<rootDir>/test/setup.ts'],
  // Playwright runs e2e/, pseudo/, dev-smoke/ and parity/ in a browser (docs/dev-setup.md, docs/i18n.md).
  testPathIgnorePatterns: [
    '/node_modules/',
    '<rootDir>/e2e/',
    '<rootDir>/pseudo/',
    '<rootDir>/dev-smoke/',
    '<rootDir>/parity/',
  ],
  moduleNameMapper: {
    // A bundled sound is a number of Metro's asset registry; the transform of jest-expo for it is replaced above.
    '\\.mp3$': '<rootDir>/test/asset.ts',
    // PowerSync ships ES modules only, which Jest cannot require.
    '^@dawwen/sync/(client|react)$': '<rootDir>/test/sync-client.ts',
    '^@powersync/react-native$': '<rootDir>/test/native-sqlite.ts',
    '^@op-engineering/op-sqlite$': '<rootDir>/test/native-sqlite.ts',
    // Zod's English for src/zod-locales.ts: its `exports` give the ES module also to `require`.
    '^zod/v4/locales/(.*)\\.js$': 'zod/v4/locales/$1.cjs',
    // The parser that src/phone-numbers.ts takes in the web build (metro/first-route.ts), as CommonJS.
    '^libphonenumber-js/es6/(.*)$': '<rootDir>/node_modules/libphonenumber-js/build/$1',
    '^lucide-react-native/icons/(.*)$':
      '<rootDir>/../../packages/ui/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|@formatjs|intl-messageformat|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  // Files with types only have no code to count.
  collectCoverageFrom: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}', '!src/**/types.ts'],
  coverageThreshold: {
    global: {
      statements: 80,
      branches: 75,
      functions: 80,
      lines: 80,
    },
  },
};
