// SPDX-License-Identifier: AGPL-3.0-only
// The browser's way out of the app (T0.9-16): a new tab, never the app's own tab. The phones' file is used by the other
// tests, through `Linking.openURL`.
import { openExternal } from '../src/open-external.ts';

test('[T0.9-16] an outside address opens in a new tab without access back to the app', () => {
  const open = jest.fn(() => null);
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { open } });
  openExternal('https://github.com/toctive-com/dawwen/issues/new?template=dogfood-capture.yml');
  expect(open).toHaveBeenCalledWith(
    'https://github.com/toctive-com/dawwen/issues/new?template=dogfood-capture.yml',
    '_blank',
    'noopener,noreferrer',
  );
});
