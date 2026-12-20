// SPDX-License-Identifier: AGPL-3.0-only
import { renderRouter, screen } from 'expo-router/testing-library';

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
  delete process.env.EXPO_PUBLIC_PSEUDO_LOCALE;
});

test('a developer can open the app in a pseudo-locale', async () => {
  process.env.EXPO_PUBLIC_PSEUDO_LOCALE = 'en-XA';
  await renderRouter('./app');
  expect(screen.getByRole('heading', { name: '[Ðåwwéñ···]' })).toBeOnTheScreen();
});

test('a released app ignores the pseudo-locale', async () => {
  process.env.EXPO_PUBLIC_PSEUDO_LOCALE = 'en-XA';
  Object.assign(globalThis, { __DEV__: false });
  await renderRouter('./app');
  expect(screen.getByRole('heading', { name: 'Dawwen' })).toBeOnTheScreen();
});
