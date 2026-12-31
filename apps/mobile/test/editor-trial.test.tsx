// SPDX-License-Identifier: AGPL-3.0-only
import { fireEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { type StyleProp, StyleSheet, type TextStyle } from 'react-native';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const deviceIn = (tag: string) => {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
};

const styleOf = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style as StyleProp<TextStyle>);

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('prose is one input without a direction; each checklist line is a row that starts on its own side', async () => {
  deviceIn('en-US');
  await renderRouter('./app', { initialUrl: '/dev/editor' });
  // The system orders each paragraph of the prose by itself: nothing may force one direction on all of them.
  expect(styleOf('prose-0')).not.toHaveProperty('writingDirection');
  expect(styleOf('prose-0')).not.toHaveProperty('textAlign');
  expect(screen.getByTestId('prose-0').props.value).toBe(
    'Send the invoice to Hassan by 3:30\nالدفعة 1500 جنيه، رقم الفاتورة INV-2026-07\n',
  );
  expect(styleOf('title')).toMatchObject({ writingDirection: 'rtl' });
  expect(styleOf('label-3')).toMatchObject({ writingDirection: 'rtl' });
  expect(styleOf('label-4')).toMatchObject({ writingDirection: 'ltr' });
  // An Arabic row in an English interface has its box on the right, where its label starts.
  expect(screen.getByTestId('row-3')).toHaveStyle({ flexDirection: 'row-reverse' });
  expect(screen.getByTestId('row-4')).not.toHaveStyle({ flexDirection: 'row-reverse' });
  expect(screen.getByTestId('directions')).toHaveTextContent('ltr rtl ltr rtl ltr rtl');
});

test('a tap ticks one line; Enter adds a row; Backspace on an empty row leaves the list', async () => {
  deviceIn('ar-EG');
  await renderRouter('./app', { initialUrl: '/dev/editor' });
  await fireEvent.press(screen.getByTestId('check-4'));
  expect(screen.getByTestId('check-4')).toBeChecked();
  expect(screen.getByTestId('check-5')).toBeChecked();
  await fireEvent.press(screen.getByTestId('check-5'));
  expect(screen.getByTestId('check-5')).not.toBeChecked();

  await fireEvent(screen.getByTestId('label-3'), 'submitEditing');
  expect(screen.getByTestId('label-4').props.value).toBe('');
  expect(screen.getByTestId('label-5').props.value).toBe('Bread');
  await fireEvent.changeText(screen.getByTestId('label-4'), 'Eggs 12');
  expect(screen.getByTestId('label-4').props.value).toBe('Eggs 12');
  await fireEvent.changeText(screen.getByTestId('label-4'), '');
  await fireEvent(screen.getByTestId('label-4'), 'keyPress', { nativeEvent: { key: 'Backspace' } });
  expect(screen.getByTestId('prose-4').props.value).toBe('');
  expect(screen.queryByTestId('label-4')).toBeNull();

  await fireEvent.changeText(screen.getByTestId('prose-0'), 'سطر واحد\n');
  expect(screen.getByTestId('directions')).toHaveTextContent(/^rtl ltr rtl ltr ltr rtl$/u);
  await fireEvent.changeText(screen.getByTestId('title'), 'Call Hassan');
  expect(styleOf('title')).toMatchObject({ writingDirection: 'ltr' });
});

test('a released app does not have the page', async () => {
  deviceIn('en-US');
  Object.assign(globalThis, { __DEV__: false });
  await renderRouter('./app', { initialUrl: '/dev/editor' });
  expect(screen).toHavePathname('/today');
});
