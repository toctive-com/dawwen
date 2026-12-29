// SPDX-License-Identifier: AGPL-3.0-only
import { fireEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen, within } from 'expo-router/testing-library';
import { type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const deviceIn = (tag: string) => {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
};

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('the week of the trial starts on Saturday, shades Friday and Saturday, and lays out from the start side', async () => {
  deviceIn('ar-EG');
  await renderRouter('./app', { initialUrl: '/dev/calendar' });
  const columns = screen.getAllByTestId(/^day-/).map((column) => column.props.testID as string);
  expect(columns[0]).toBe('day-2026-12-26');
  expect(columns.at(-1)).toBe('day-2027-01-01');
  expect(JSON.stringify(screen.toJSON())).toContain('"direction":"rtl"');
  // The timeline places its bars by `start`, which the layout puts on the right in Arabic.
  expect(screen.getByTestId('bar-branch')).toHaveStyle({ start: '10.71%', width: '53.57%' });
  const background = (id: string): unknown =>
    (
      StyleSheet.flatten(screen.getByTestId(id).props.style as StyleProp<ViewStyle>) as
        ViewStyle | undefined
    )?.backgroundColor;
  expect(background('day-2026-12-26')).toBeDefined();
  expect(background('day-2027-01-01')).toBeDefined();
  expect(background('day-2026-12-27')).toBeUndefined();
});

test('a screen reader moves a block one day without dragging (WCAG 2.5.7)', async () => {
  deviceIn('en-US');
  await renderRouter('./app', { initialUrl: '/dev/calendar' });
  const block = screen.getByTestId('block-supplier');
  expect(within(screen.getByTestId('day-2026-12-26')).getByTestId('block-supplier')).toBe(block);
  await fireEvent(block, 'accessibilityAction', { nativeEvent: { actionName: 'later' } });
  expect(
    within(screen.getByTestId('day-2026-12-27')).getByTestId('block-supplier'),
  ).toBeOnTheScreen();
  await fireEvent(screen.getByTestId('block-supplier'), 'accessibilityAction', {
    nativeEvent: { actionName: 'earlier' },
  });
  expect(
    within(screen.getByTestId('day-2026-12-26')).getByTestId('block-supplier'),
  ).toBeOnTheScreen();
});

test('a released app does not have the page', async () => {
  deviceIn('en-US');
  Object.assign(globalThis, { __DEV__: false });
  await renderRouter('./app', { initialUrl: '/dev/calendar' });
  expect(screen).toHavePathname('/today');
});
