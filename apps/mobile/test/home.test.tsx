// SPDX-License-Identifier: AGPL-3.0-only
import { getLocales } from 'expo-localization';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import type * as SecureStore from './secure-store';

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

test('while the stored session is read, the screens of the account wait behind the cover', async () => {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: 'en-US' }] as unknown as ReturnType<typeof getLocales>);
  // A slow keychain, as Credential Manager on Windows: the session stays unknown until it answers.
  let answer = () => {};
  const read = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const { getItemAsync } = jest.requireMock<typeof SecureStore>('expo-secure-store');
  const original = getItemAsync.getMockImplementation();
  getItemAsync.mockImplementation(async (key) => {
    await read;
    return original?.(key) ?? null;
  });
  try {
    await renderRouter('./app');
    expect(screen.queryAllByRole('heading')).toEqual([]);
    expect(screen.queryByTestId('workspaces')).toBeNull();

    await act(() => answer());
    expect(await screen.findByRole('heading', { name: 'Dawwen' })).toBeOnTheScreen();
    expect(screen.getByTestId('workspaces')).toBeOnTheScreen();
  } finally {
    if (original) getItemAsync.mockImplementation(original);
  }
});
