// SPDX-License-Identifier: AGPL-3.0-only
import { COLORS } from '@dawwen/ui';
import { renderRouter, screen } from 'expo-router/testing-library';

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('a developer can look at every theme', async () => {
  await renderRouter('./app', { initialUrl: '/dev/tokens' });
  for (const [name, { text }] of Object.entries(COLORS)) {
    expect(screen.getByText(name)).toHaveStyle({ color: text });
  }
});

test('a released app does not have the page', async () => {
  Object.assign(globalThis, { __DEV__: false });
  await renderRouter('./app', { initialUrl: '/dev/tokens' });
  expect(screen).toHavePathname('/today');
});
