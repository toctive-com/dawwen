// SPDX-License-Identifier: AGPL-3.0-only
import { fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { changeLanguage } from '../src/i18n';

const open = () => renderRouter('./app', { initialUrl: '/dev/language' });
const press = (role: 'radio' | 'checkbox', name: string) =>
  fireEvent.press(screen.getByRole(role, { name }));
const direction = () =>
  /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1] ?? 'none';

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('a new language changes texts and direction at once, and keeps the page and what is typed', async () => {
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

const choose = (locale: 'ar' | 'en') => ({ choose: locale });
const hold = { hold: 1 } as const;
const release = { hold: -1 } as const;
test.each([
  ['nothing holds it', [choose('en')], 'en'],
  ['it is held', [hold, choose('en')], 'ar'],
  ['it is free again', [hold, choose('en'), release], 'en'],
  ['one of two lets it go', [hold, hold, choose('en'), release], 'ar'],
  ['both let it go', [hold, hold, choose('en'), release, release], 'en'],
  ['the user changes back while it is held', [hold, choose('en'), choose('ar'), release], 'ar'],
])('when %s, the language is right', (_, changes, locale) => {
  const start = { locale: 'ar', chosen: 'ar', holds: 0 } as const;
  expect(changes.reduce(changeLanguage, start).locale).toBe(locale);
});

test('a release build has no page for this', async () => {
  Object.assign(globalThis, { __DEV__: false });
  await open();
  expect(screen).toHavePathname('/today');
});
