// SPDX-License-Identifier: AGPL-3.0-only
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

test.each([
  ['ar-EG', 'دوّن', 'rtl'],
  ['en-US', 'Dawwen', 'ltr'],
])(
  'on a device in %s the app opens on the home screen in that language',
  async (tag, name, direction) => {
    jest
      .mocked(getLocales)
      .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
    await renderRouter('./app');
    expect(screen).toHavePathname('/');
    expect(screen.getByRole('heading', { name })).toBeOnTheScreen();
    expect(JSON.stringify(screen.toJSON())).toContain(`"direction":"${direction}"`);
  },
);
