// SPDX-License-Identifier: AGPL-3.0-only
// The frame of app/(tabs) in a browser when its chunk keeps failing to load: a connection that dropped, or a tab left
// open across a deploy whose old chunks are gone. The page says so, tries again, and reloads as the last resort.
import { DirectionProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type * as ReactNative from 'react-native';
import { I18nProvider } from '../src/i18n';
import { RETRY_DELAYS_MS, TabsFrame } from '../src/shell/tabs-frame.tsx';
import { AppThemeProvider } from '../src/theme';

const mockFrame = { failing: true, loads: 0 };

jest.mock('../src/shell/frame', () => {
  mockFrame.loads += 1;
  if (mockFrame.failing) throw new Error('The chunk did not load');
  const { Text } = jest.requireActual<typeof ReactNative>('react-native');
  return { ShellFrame: () => <Text>frame</Text> };
});

const FAILED = 'The app could not load. Check the connection and try again.';
const RETRY = 'Try again';

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
const events = new EventTarget();
let online = true;

beforeAll(() => {
  process.on('unhandledRejection', onUnhandled);
  Object.assign(globalThis, {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  });
  Object.defineProperty(globalThis.navigator, 'onLine', { get: () => online, configurable: true });
});
afterAll(() => {
  process.off('unhandledRejection', onUnhandled);
  Reflect.deleteProperty(globalThis, 'addEventListener');
  Reflect.deleteProperty(globalThis, 'removeEventListener');
  Reflect.deleteProperty(globalThis.navigator, 'onLine');
});
beforeEach(() => jest.useFakeTimers({ advanceTimers: true }));
afterEach(() => jest.useRealTimers());

const app = (children: ReactNode) => (
  <AppThemeProvider>
    <I18nProvider>
      <DirectionProvider direction="ltr">{children}</DirectionProvider>
    </I18nProvider>
  </AppThemeProvider>
);

/** Lets every automatic try run and fail. */
async function exhaustTries() {
  await act(() => jest.advanceTimersByTimeAsync(0));
  for (const delay of RETRY_DELAYS_MS) await act(() => jest.advanceTimersByTimeAsync(delay));
  // The last failure settles after its timer.
  await act(() => jest.advanceTimersByTimeAsync(0));
}

// The tests run in order and share the module: none loads the frame until the last.
test('says so after the automatic tries, with a button to try again', async () => {
  online = false;
  const reload = jest.fn();
  await render(app(<TabsFrame reload={reload} />));
  await act(() => jest.advanceTimersByTimeAsync(0));
  // While it tries, nothing: the page's background, as before the frame was there.
  expect(screen.queryByText(FAILED)).toBeNull();
  await exhaustTries();
  expect(mockFrame.loads).toBe(1 + RETRY_DELAYS_MS.length);
  expect(screen.getByTestId('frame-failed')).toHaveProp('accessibilityRole', 'alert');
  expect(screen.getByText(FAILED)).toBeTruthy();
  // Offline, the button tries again and leaves the page as it is: a reload would only show the browser's error.
  await fireEvent.press(screen.getByRole('button', { name: RETRY }));
  await act(() => jest.advanceTimersByTimeAsync(0));
  expect(mockFrame.loads).toBe(2 + RETRY_DELAYS_MS.length);
  expect(reload).not.toHaveBeenCalled();
  expect(screen.getByText(FAILED)).toBeTruthy();
  await screen.unmount();
});

test('reloads the page when the button fails while the browser is online, as when a deploy removed the chunk', async () => {
  online = true;
  const reload = jest.fn();
  await render(app(<TabsFrame reload={reload} />));
  await exhaustTries();
  expect(reload).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: RETRY }));
  await act(() => jest.advanceTimersByTimeAsync(0));
  expect(reload).toHaveBeenCalledTimes(1);
  await screen.unmount();
});

test('tries again when the browser is back online, and then shows the frame', async () => {
  online = false;
  const reload = jest.fn();
  await render(app(<TabsFrame reload={reload} />));
  await exhaustTries();
  expect(screen.getByText(FAILED)).toBeTruthy();
  mockFrame.failing = false;
  online = true;
  await act(async () => {
    events.dispatchEvent(new Event('online'));
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(await screen.findByText('frame')).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

test('leaves no rejection unhandled', async () => {
  jest.useRealTimers();
  await new Promise((resolve) => setImmediate(resolve));
  expect(unhandled).toEqual([]);
});
