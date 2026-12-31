// SPDX-License-Identifier: AGPL-3.0-only
// The frame of app/(tabs) on a phone, whose one bundle already holds it. Browsers load it later: tabs-frame.tsx.
export { ShellFrame as TabsFrame } from './frame';

/** Nothing to load: the frame is in the bundle. */
export const preloadTabsFrame = (): Promise<void> => Promise.resolve();
