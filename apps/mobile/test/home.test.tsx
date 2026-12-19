// SPDX-License-Identifier: AGPL-3.0-only
import { renderRouter, screen } from 'expo-router/testing-library';

test('the app opens on the home screen', async () => {
  await renderRouter('./app');
  expect(screen).toHavePathname('/');
  expect(screen.getByRole('header', { name: 'دوّن' })).toBeOnTheScreen();
});
