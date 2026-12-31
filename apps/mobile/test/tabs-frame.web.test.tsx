// SPDX-License-Identifier: AGPL-3.0-only
// The frame of app/(tabs) in a browser loads with the session, not with its layout (06-quality §5), and without a
// Suspense boundary, whose reveal React holds back for 300 ms on every signed-in start. A failed load is tried again.
// What happens when it keeps failing: tabs-frame-failure.web.test.tsx.
import { act, render, screen } from '@testing-library/react-native';
import type * as ReactNative from 'react-native';
import type * as Frame from '../src/shell/frame';
import { preloadTabsFrame, RETRY_DELAYS_MS, TabsFrame } from '../src/shell/tabs-frame.tsx';
import type * as PhoneFrame from '../src/shell/tabs-frame.native';

const mockFrame = { failuresLeft: 0, loads: 0 };

jest.mock('../src/shell/frame', () => {
  mockFrame.loads += 1;
  if (mockFrame.failuresLeft > 0) {
    mockFrame.failuresLeft -= 1;
    throw new Error('The chunk did not load');
  }
  const { Text } = jest.requireActual<typeof ReactNative>('react-native');
  return { ShellFrame: () => <Text>frame</Text> };
});

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
beforeAll(() => process.on('unhandledRejection', onUnhandled));
afterAll(() => {
  process.off('unhandledRejection', onUnhandled);
});
afterEach(() => jest.useRealTimers());

// The tests run in order: the first loads the frame, the next find it loaded.
test('tries a load that failed again, and shows the frame without a reload', async () => {
  jest.useFakeTimers({ advanceTimers: true });
  mockFrame.failuresLeft = 2;
  const reload = jest.fn();
  // The session's load fails first, quietly: the frame tries again when it renders.
  preloadTabsFrame();
  await render(<TabsFrame reload={reload} />);
  await act(() => jest.advanceTimersByTimeAsync(0));
  expect(screen.queryByText('frame')).toBeNull();
  await act(() => jest.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0]));
  expect(screen.getByText('frame')).toBeTruthy();
  expect(mockFrame.loads).toBe(3);
  expect(reload).not.toHaveBeenCalled();
  // Let Node report what was left unhandled.
  await act(() => new Promise((resolve) => setImmediate(resolve)));
  expect(unhandled).toEqual([]);
});

test('shows a frame that the session loaded at once, in the first render', async () => {
  preloadTabsFrame();
  await act(() => Promise.resolve());
  await render(<TabsFrame />);
  expect(screen.getByText('frame')).toBeTruthy();
});

test('loads the frame once, however often it is asked for', () => {
  const loads = mockFrame.loads;
  preloadTabsFrame();
  preloadTabsFrame();
  expect(mockFrame.loads).toBe(loads);
});

test('is the frame itself on a phone, whose one bundle holds it', () => {
  const phone = jest.requireActual<typeof PhoneFrame>('../src/shell/tabs-frame.native.tsx');
  const frame = jest.requireMock<typeof Frame>('../src/shell/frame');
  expect(phone.TabsFrame).toBe(frame.ShellFrame);
});
