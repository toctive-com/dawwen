// SPDX-License-Identifier: AGPL-3.0-only
import { renderRouter, screen } from 'expo-router/testing-library';

afterEach(() => {
  delete process.env.EXPO_PUBLIC_PSEUDO_LOCALE;
});

test('a developer can open the app in a pseudo-locale', async () => {
  process.env.EXPO_PUBLIC_PSEUDO_LOCALE = 'en-XA';
  await renderRouter('./app');
  expect(screen.getByRole('header', { name: '[Ðåwwéñ···]' })).toBeOnTheScreen();
});
