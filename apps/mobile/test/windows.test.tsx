// SPDX-License-Identifier: AGPL-3.0-only
// Dialogs, sheets and messages as on a phone. packages/ui/test has the tests for the browser.
import { TOAST_MILLISECONDS } from '@dawwen/ui';
import { act, fireEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';

const open = () => renderRouter('./app', { initialUrl: '/dev/components' });
const press = async (name: string) => {
  await fireEvent.press(screen.getByRole('button', { name }));
};
const wait = async (milliseconds: number) => {
  await act(() => {
    jest.advanceTimersByTime(milliseconds);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('a message is said aloud and goes away after 8 seconds', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
  await open();
  await press('Show a message');
  expect(say).toHaveBeenCalledWith('Saved');
  await wait(TOAST_MILLISECONDS - 1);
  expect(screen.getByTestId('toast')).toBeOnTheScreen();
  await wait(1);
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('[F0.2-AC8] with a screen reader a message stays until the page changes', async () => {
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  await open();
  await press('Show a message');
  await wait(TOAST_MILLISECONDS * 10);
  expect(screen.getByTestId('toast')).toBeOnTheScreen();
  await act(() => {
    router.replace('/');
  });
  expect(screen.queryByTestId('toast')).toBeNull();
});

test('Back on Android closes a question', async () => {
  await open();
  await press('Open a question');
  expect(screen.getByRole('heading', { name: 'Delete the recording?' })).toBeOnTheScreen();
  await fireEvent(screen.getByTestId('window'), 'requestClose');
  expect(screen.queryByText('Delete the recording?')).toBeNull();
});
