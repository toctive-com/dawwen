// SPDX-License-Identifier: AGPL-3.0-only
// The quick-capture sheet in a browser: it is not on the first route of the web app, it loads the first time it opens,
// stays mounted after that, and a load that fails says so and lets the next open try again.
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, render, screen } from '@testing-library/react-native';
import type * as ReactNative from 'react-native';
import { QuickCaptureHost } from '../src/capture/quick-capture-host.tsx';
import { closeQuickCapture, openQuickCapture } from '../src/capture/quick-capture-store';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }));

const mockSheet = { failing: true, loads: 0 };

jest.mock('../src/capture/quick-capture', () => {
  mockSheet.loads += 1;
  if (mockSheet.failing) throw new Error('The chunk did not load');
  const { Text } = jest.requireActual<typeof ReactNative>('react-native');
  return { QuickCaptureHost: () => <Text>sheet</Text> };
});

const FAILED = 'The app could not load. Check the connection and try again.';

const app = (
  <AppThemeProvider>
    <I18nProvider>
      <DirectionProvider direction="ltr">
        <ToastProvider closeLabel="Close" route="/today">
          <QuickCaptureHost />
        </ToastProvider>
      </DirectionProvider>
    </I18nProvider>
  </AppThemeProvider>
);

// The tests run in order and share the module, which loads once.
test('nothing loads while the sheet has not opened', async () => {
  await render(app);
  expect(mockSheet.loads).toBe(0);
  expect(screen.queryByText('sheet')).toBeNull();
});

test('a load that fails closes the sheet and says so, and the next open tries again', async () => {
  await render(app);
  await act(() => {
    openQuickCapture();
  });
  expect(mockSheet.loads).toBe(1);
  expect(screen.getByText(FAILED)).toBeOnTheScreen();
  expect(screen.queryByText('sheet')).toBeNull();

  mockSheet.failing = false;
  await act(() => {
    openQuickCapture();
  });
  expect(mockSheet.loads).toBe(2);
  expect(screen.getByText('sheet')).toBeOnTheScreen();
});

test('once loaded, the sheet stays mounted when it closes, so what was written stays', async () => {
  await render(app);
  expect(screen.getByText('sheet')).toBeOnTheScreen();
  await act(() => {
    closeQuickCapture();
  });
  expect(screen.getByText('sheet')).toBeOnTheScreen();
  expect(mockSheet.loads).toBe(2);
});
