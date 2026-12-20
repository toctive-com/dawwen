// SPDX-License-Identifier: AGPL-3.0-only
import { fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

const open = () => renderRouter('./app', { initialUrl: '/dev/language' });
const press = (role: 'radio' | 'checkbox', name: string) =>
  fireEvent.press(screen.getByRole(role, { name }));
const direction = () =>
  /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1] ?? 'none';

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('[F0.2-AC6] a new language changes texts and direction at once, and keeps the page and what is typed', async () => {
  await open();
  await press('radio', 'English');
  await fireEvent.changeText(screen.getByLabelText('Draft'), 'كلّم المورد');
  expect(screen.getByRole('heading', { name: 'Dawwen' })).toBeOnTheScreen();
  expect(direction()).toBe('ltr');

  await press('radio', 'العربية');
  expect(screen.getByRole('heading', { name: 'دوّن' })).toBeOnTheScreen();
  expect(direction()).toBe('rtl');
  expect(screen).toHavePathname('/dev/language');
  expect(screen.getByLabelText('Draft')).toHaveDisplayValue('كلّم المورد');
});

test('during a recording the new language waits and says so', async () => {
  await open();
  await press('radio', 'English');
  await press('checkbox', 'Recording');
  await press('radio', 'العربية');
  expect(screen.getByText('It will change when the recording ends')).toBeOnTheScreen();
  expect(direction()).toBe('ltr');

  await press('checkbox', 'Recording');
  expect(direction()).toBe('rtl');
  expect(screen.queryByText('هيتطبّق بعد ما التسجيل يخلص')).toBeNull();
});

test('a release build has no page for this', async () => {
  Object.assign(globalThis, { __DEV__: false });
  await open();
  expect(screen).toHavePathname('/');
});
