// SPDX-License-Identifier: AGPL-3.0-only
// The components run here as they do in a browser. The tests of apps/mobile use the version for phones.
import { defineConfig } from 'vitest/config';
import { webResolve } from './web-aliases.js';

export default defineConfig({
  define: { __DEV__: 'true' },
  resolve: webResolve,
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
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
