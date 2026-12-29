// SPDX-License-Identifier: AGPL-3.0-only
import { act, fireEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';

const before = Dimensions.get('window');
const resize = (width: number) =>
  act(() => {
    const window = { ...before, width };
    Dimensions.set({ window, screen: window });
  });
const open = (initialUrl: string) => renderRouter('./app', { initialUrl });
const choose = (note: number) =>
  fireEvent.press(screen.getByRole('button', { name: `ملاحظة ${String(note)}` }));

afterEach(async () => {
  Object.assign(globalThis, { __DEV__: true });
  await resize(before.width);
});

test('a chosen note and its draft stay while the window changes', async () => {
  await resize(1280);
  await open('/dev/layout');
  expect(screen.getByText('اختار ملاحظة')).toBeOnTheScreen();
  await choose(5);
  expect(screen).toHavePathname('/dev/layout/5');
  await fireEvent.changeText(screen.getByTestId('draft'), 'كلّم المورد');

  for (const width of [800, 390, 1280]) {
    await resize(width);
    expect(screen).toHavePathname('/dev/layout/5');
    expect(screen.getByTestId('draft')).toHaveDisplayValue('كلّم المورد');
  }
});

test('in a narrow window the note takes the place of the list, and Back returns to it', async () => {
  await resize(390);
  await open('/dev/layout');
  await choose(5);
  expect(screen.queryByRole('button', { name: 'ملاحظة 6' })).toBeNull();

  await act(() => {
    router.back();
  });
  expect(screen).toHavePathname('/dev/layout');
  expect(screen.getByRole('button', { name: 'ملاحظة 6' })).toBeOnTheScreen();
});

test('one step back leads to the list after many notes', async () => {
  await resize(1280);
  await open('/dev/layout');
  await choose(5);
  await choose(6);
  expect(screen).toHavePathname('/dev/layout/6');
  await act(() => {
    router.back();
  });
  expect(screen).toHavePathname('/dev/layout');
  expect(screen.getByRole('button', { name: 'ملاحظة 6' })).toBeOnTheScreen();
});

test('a link to a note has the list behind it', async () => {
  await resize(390);
  await open('/dev/layout/7');
  expect(screen.getByRole('heading', { name: 'ملاحظة 7' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'رجوع' }));
  expect(screen.getByRole('button', { name: 'ملاحظة 7' })).toBeOnTheScreen();
});

test('other builds do not have the page', async () => {
  Object.assign(globalThis, { __DEV__: false });
  await open('/dev/layout');
  expect(screen).toHavePathname('/today');
});
