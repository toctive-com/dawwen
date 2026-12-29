// SPDX-License-Identifier: AGPL-3.0-only
import { COLORS } from '@dawwen/ui';
import { act, fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { StatusBar } from 'expo-status-bar';
import { AccessibilityInfo, Appearance } from 'react-native';

jest.mock('expo-status-bar', () => ({ StatusBar: jest.fn(() => null) }));

type Listener = (value: boolean) => void;
let contrastListener: Listener | undefined;

beforeEach(() => {
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockResolvedValue(false);
  jest
    .spyOn(AccessibilityInfo, 'addEventListener')
    .mockImplementation((event: string, listener: Listener) => {
      if (event === 'darkerSystemColorsChanged') contrastListener = listener;
      return { remove: () => undefined };
    });
});

afterEach(() => jest.restoreAllMocks());

const rendered = () => JSON.stringify(screen.toJSON());

test('the app follows the device until the user chooses a theme', async () => {
  await renderRouter('./app', { initialUrl: '/dev/tokens' });
  expect(screen.getByRole('radio', { name: 'use system' })).toBeChecked();

  await fireEvent.press(screen.getByRole('radio', { name: 'use dark' }));
  expect(screen.getByRole('radio', { name: 'use dark' })).toBeChecked();
  expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('dark');
  // The first colour of the tree is the one behind every screen.
  expect(rendered()).toMatch(new RegExp(`^.*?"backgroundColor":"${COLORS.dark.background}"`));

  expect(jest.mocked(StatusBar).mock.lastCall?.[0]).toEqual({ style: 'light' });

  await fireEvent.press(screen.getByRole('radio', { name: 'use system' }));
  expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('auto');
});

test('the theme can be chosen in Settings until its sections are there', async () => {
  await renderRouter('./app', { initialUrl: '/settings' });
  expect(screen.getByLabelText('Theme')).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Like the device' })).toBeChecked();

  await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('dark');
  expect(rendered()).toMatch(new RegExp(`^.*?"backgroundColor":"${COLORS.dark.background}"`));
});

test('the screens get stronger colours when the device asks for them', async () => {
  await renderRouter('./app');
  expect(rendered()).toContain(COLORS.light.background);
  await act(() => contrastListener?.(true));
  expect(screen.getByRole('heading', { name: 'Today' })).toHaveStyle({
    color: COLORS.lightContrast.text,
  });
});

test('a phone that cannot tell about contrast keeps the normal colours', async () => {
  const failure = new Error('none');
  jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockRejectedValue(failure);
  await renderRouter('./app');
  expect(screen.getByRole('heading', { name: 'Today' })).toHaveStyle({ color: COLORS.light.text });
});
