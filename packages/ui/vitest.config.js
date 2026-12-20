// SPDX-License-Identifier: AGPL-3.0-only
// The components run here as they do in a browser. The tests of apps/mobile use the version for phones.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __DEV__: 'true' },
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: 'react-native-web' },
      {
        find: /^react-native-svg$/,
        replacement: 'react-native-svg/lib/module/ReactNativeSVG.web.js',
      },
      {
        find: /^@react-native\/assets-registry\/registry$/,
        replacement: 'react-native-web/dist/modules/AssetRegistry/index.js',
      },
    ],
    // Not the files for `require`: these load React Native itself.
    mainFields: ['module'],
    extensions: ['.web.js', '.mjs', '.js', '.ts', '.tsx', '.json'],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    server: {
      deps: {
        inline: [
          /lucide-react-native/,
          /react-native-svg/,
          /react-native-safe-area-context/,
          /react-native-gesture-handler/,
          /react-native-reanimated/,
          /react-native-worklets/,
        ],
      },
    },
  },
});
