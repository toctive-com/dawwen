// SPDX-License-Identifier: AGPL-3.0-only
// The gallery of the components (docs/design-system.md, "The gallery").
import type { StorybookConfig } from '@storybook/react-vite';
import { webResolve } from '../../web-aliases.js';

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../*.stories.tsx'],
  // The fonts and the colours of the web app.
  staticDirs: ['../../../../apps/mobile/public'],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  typescript: { reactDocgen: false },
  viteFinal: (vite) => ({
    ...vite,
    define: { ...vite.define, __DEV__: 'false' },
    // Merging would look for the files of phones first.
    resolve: { ...vite.resolve, ...webResolve },
    // react-native-svg names parts of React Native that browsers do not have, and does not use them. Metro allows it too.
    build: {
      ...vite.build,
      rolldownOptions: { ...vite.build?.rolldownOptions, shimMissingExports: true },
    },
  }),
};

export default config;
