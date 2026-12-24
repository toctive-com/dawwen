// SPDX-License-Identifier: AGPL-3.0-only
// The warning of F0.5 "Web specifics": Safari deletes a site's storage after 7 days without a visit.
import { DirectionProvider } from '@dawwen/ui';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { isTauri } from '@tauri-apps/api/core';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';
import { needsSafariNotice, StorageNotice } from '../src/storage-notice.tsx';

jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false) }));

const APPLE = 'Apple Computer, Inc.';
const stored = new Map<string, string>();

function browser(vendor: string, { standalone = false } = {}) {
  Object.defineProperty(globalThis.navigator, 'vendor', { value: vendor, configurable: true });
  Object.defineProperty(globalThis, 'matchMedia', {
    value: (query: string) => ({ matches: standalone && query === '(display-mode: standalone)' }),
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    },
    configurable: true,
  });
}

afterEach(() => {
  stored.clear();
  for (const name of ['matchMedia', 'localStorage']) Reflect.deleteProperty(globalThis, name);
  Reflect.deleteProperty(globalThis.navigator, 'vendor');
});

test('[T0.5-13] Safari in a tab is warned; Chromium, an installed web app and the desktop app are not', () => {
  browser(APPLE);
  expect(needsSafariNotice()).toBe(true);
  browser('Google Inc.');
  expect(needsSafariNotice()).toBe(false);
  browser(APPLE, { standalone: true });
  expect(needsSafariNotice()).toBe(false);
  browser(APPLE);
  jest.mocked(isTauri).mockReturnValueOnce(true);
  expect(needsSafariNotice()).toBe(false);
});

test('[T0.5-13] the warning names the way out and stays away once hidden', async () => {
  browser(APPLE);
  await render(
    <AppThemeProvider>
      <I18nProvider>
        <DirectionProvider direction="ltr">
          <StorageNotice />
        </DirectionProvider>
      </I18nProvider>
    </AppThemeProvider>,
  );
  expect(screen.getByText(/Add to Home Screen/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));
  expect(screen.queryByTestId('safari-storage')).toBeNull();
  expect(needsSafariNotice()).toBe(false);
});
