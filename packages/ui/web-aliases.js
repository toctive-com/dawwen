// SPDX-License-Identifier: AGPL-3.0-only
/** Gives Vite the browser version of the packages for phones, for the tests and for the gallery. */
export const webResolve = {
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
};
