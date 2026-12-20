// SPDX-License-Identifier: AGPL-3.0-only
// The app and packages/ui must load the same copies. Two copies of React Native or of a library with native code have
// two states and register everything twice. pnpm makes a copy for each set of peers, and nothing else tells us.
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

const root = resolve(import.meta.dirname, '../..');

test.each([
  'react',
  'react-dom',
  'react-native',
  'react-native-gesture-handler',
  'react-native-reanimated',
  'react-native-worklets',
  'react-native-safe-area-context',
  'react-native-svg',
  'react-native-web',
])('the app and the design system use one copy of %s', (name) => {
  const [app, ui] = ['apps/mobile', 'packages/ui'].map((dir) =>
    join(root, dir, 'node_modules', name),
  ) as [string, string];
  expect(existsSync(ui)).toBe(true);
  expect(realpathSync(ui)).toBe(realpathSync(app));
});
