// SPDX-License-Identifier: AGPL-3.0-only
// The components as on a phone. packages/ui/test has the tests for the browser.
import { act, fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

const open = () => renderRouter('./app', { initialUrl: '/dev/components' });

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('a developer can look at the components in both directions', async () => {
  await open();
  expect(screen.getByRole('heading', { name: 'المكونات' })).toHaveStyle({ textAlign: 'right' });
  expect(screen.getByRole('heading', { name: 'Components' })).toHaveStyle({ textAlign: 'left' });
});

test('[F0.2-AC2] on a phone, an English title in the Arabic interface starts on the left', async () => {
  await open();
  for (const title of screen.getAllByText('Call the supplier tomorrow')) {
    expect(title).toHaveStyle({ writingDirection: 'ltr', textAlign: 'left' });
  }
  for (const title of screen.getAllByText('كلّم المورد بكرة الصبح')) {
    expect(title).toHaveStyle({ writingDirection: 'rtl', textAlign: 'right' });
  }
});

test('on a phone, a busy button tells the screen reader and ignores more presses', async () => {
  await open();
  const [save] = screen.getAllByRole('button', { name: 'احفظ' });
  await fireEvent.press(save!);
  expect(screen.getAllByRole('button', { name: 'احفظ' })[0]).toBeBusy();
  expect(screen.getAllByRole('button', { name: 'احفظ' })[0]).toBeDisabled();
  await act(() => undefined);
});

test('on a phone, a field reads its mistake aloud until it is fixed', async () => {
  await open();
  const email = screen.getByLabelText('Email');
  expect(email).toHaveProp('accessibilityHint', 'The email has no @');
  expect(screen.getByText('The email has no @')).toBeOnTheScreen();
  await fireEvent.changeText(email, 'ahmed@example.com');
  expect(screen.getByLabelText('Email')).not.toHaveProp('accessibilityHint');
  expect(screen.queryByText('The email has no @')).toBeNull();
});

test('a released app does not have the page', async () => {
  Object.assign(globalThis, { __DEV__: false });
  await open();
  expect(screen).toHavePathname('/');
});
