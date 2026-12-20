// SPDX-License-Identifier: AGPL-3.0-only
// The components run here as they do in a browser. The tests of apps/mobile use the version for phones.
import { defineConfig } from 'vitest/config';

export default defineConfig({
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
    extensions: ['.web.js', '.mjs', '.js', '.ts', '.tsx', '.json'],
  },
  test: {
    server: { deps: { inline: [/lucide-react-native/, /react-native-svg/] } },
  },
});
