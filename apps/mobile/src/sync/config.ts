// SPDX-License-Identifier: AGPL-3.0-only
// Checked by env.ts when the app is built. Expo writes the values in here, but only for this exact notation.
const url: unknown = process.env.EXPO_PUBLIC_POWERSYNC_URL;
const build: unknown = process.env.EXPO_PUBLIC_BUILD_NUMBER;

export const POWERSYNC_URL = typeof url === 'string' && url !== '' ? url : 'http://localhost:8180';

/** The number of this release of its channel; the channel comes from `channel.ts`. */
export const BUILD_NUMBER = typeof build === 'string' && build !== '' ? build : '0';
