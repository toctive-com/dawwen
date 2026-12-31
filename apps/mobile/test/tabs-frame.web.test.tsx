// SPDX-License-Identifier: AGPL-3.0-only
// The frame of app/(tabs) in a browser loads with the session, not with its layout (06-quality §5), and without a
// Suspense boundary, whose reveal React holds back for 300 ms on every signed-in start.
import { act, render, screen } from '@testing-library/react-native';
import type * as ReactNative from 'react-native';
import type * as Frame from '../src/shell/frame';
import type * as PhoneFrame from '../src/shell/tabs-frame.native';
import { preloadTabsFrame, TabsFrame } from '../src/shell/tabs-frame.tsx';

const mockLoaded = jest.fn();

jest.mock('../src/shell/frame', () => {
  mockLoaded();
  const { Text } = jest.requireActual<typeof ReactNative>('react-native');
  return { ShellFrame: () => <Text>frame</Text> };
});

// The tests run in order: the first loads the frame, the next find it loaded.
test('loads the frame when it first renders, and then shows it', async () => {
  expect(mockLoaded).not.toHaveBeenCalled();
  await render(<TabsFrame />);
  expect(await screen.findByText('frame')).toBeTruthy();
  expect(mockLoaded).toHaveBeenCalledTimes(1);
});

test('shows a frame that the session loaded at once, in the first render', async () => {
  await act(() => preloadTabsFrame());
  await render(<TabsFrame />);
  expect(screen.getByText('frame')).toBeTruthy();
});

test('loads the frame once, however often it is asked for', async () => {
  const [first, second] = await Promise.all([preloadTabsFrame(), preloadTabsFrame()]);
  expect(first).toBe(second);
  expect(mockLoaded).toHaveBeenCalledTimes(1);
});

test('is the frame itself on a phone, whose one bundle holds it', () => {
  const phone = jest.requireActual<typeof PhoneFrame>('../src/shell/tabs-frame.native.tsx');
  const frame = jest.requireMock<typeof Frame>('../src/shell/frame');
  expect(phone.TabsFrame).toBe(frame.ShellFrame);
});
