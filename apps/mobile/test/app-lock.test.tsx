// SPDX-License-Identifier: AGPL-3.0-only
// The app lock on a phone (F0.4 "App lock", D-045): the lock screen, the cover for the app switcher and the setting, in
// Arabic and English, with a fake OS prompt. The timer itself is tested in lock-policy and lock-controller.
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import * as LocalAuthentication from 'expo-local-authentication';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';
import { serializeRecord } from '../src/lock/policy';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const MIN = 60_000;
type Language = 'ar-EG' | 'en-US';
const WORDS = {
  'ar-EG': {
    title: 'دوّن مقفول',
    unlock: 'فتح',
    reason: 'فتح دوّن',
    cancel: 'إلغاء',
    failed: 'لم يتم التحقق من الهوية.',
    today: 'النهارده',
    setting: 'قفل التطبيق',
    off: 'إيقاف',
    one: 'بعد دقيقة',
    unavailable: 'لا يوجد قفل شاشة على هذا الجهاز',
  },
  'en-US': {
    title: 'Dawwen is locked',
    unlock: 'Unlock',
    reason: 'Unlock Dawwen',
    cancel: 'Cancel',
    failed: 'That did not work.',
    today: 'Today',
    setting: 'App lock',
    off: 'Off',
    one: 'After 1 minute',
    unavailable: 'This device has no screen lock',
  },
} as const;

const listeners: ((state: AppStateStatus) => void)[] = [];
const move = (state: AppStateStatus) =>
  act(() => {
    for (const listener of listeners) listener(state);
  });

function withPasscode() {
  jest
    .mocked(LocalAuthentication.getEnrolledLevelAsync)
    .mockResolvedValue(LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG);
}

function answer(...results: ({ success: true } | { success: false; error: string })[]) {
  const mocked = jest.mocked(LocalAuthentication.authenticateAsync).mockReset();
  for (const result of results) mocked.mockResolvedValueOnce(result as never);
  mocked.mockResolvedValue({ success: true });
}

/** The phone left the app `minutes` ago, unlocked. */
const leftAgo = (minutes: number) =>
  items.set(
    'dawwen.lock',
    serializeRecord({ isLocked: false, backgroundAt: Date.now() - minutes * MIN }),
  );

async function open(language: Language, initialUrl?: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient();
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', initialUrl === undefined ? {} : { initialUrl });
}

beforeEach(() => {
  listeners.length = 0;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.push(listener);
    return { remove: jest.fn() };
  });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  items.delete('dawwen.lock');
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest
    .mocked(LocalAuthentication.getEnrolledLevelAsync)
    .mockResolvedValue(LocalAuthentication.SecurityLevel.NONE);
  answer();
});

describe.each(Object.keys(WORDS) as Language[])('in %s', (language) => {
  const words = WORDS[language];

  test('[F0.4-AC9] after 5 minutes away a cold start asks for biometrics/passcode and shows no data', async () => {
    withPasscode();
    leftAgo(6);
    answer({ success: false, error: 'user_cancel' });
    await open(language);
    expect(await screen.findByTestId('app-lock')).toHaveTextContent(words.title, { exact: false });
    // The prompt of the system opened by itself, in the language of the app.
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        promptMessage: words.reason,
        cancelLabel: words.cancel,
        disableDeviceFallback: false,
      }),
    );
    // Nothing of the account is rendered behind the lock.
    expect(screen.queryByRole('heading', { name: words.today })).toBeNull();
    expect(screen.queryByTestId('tab-bar')).toBeNull();
    expect(screen.queryByTestId('app-lock-failed')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: words.unlock }));
    await waitFor(() => expect(screen.queryByTestId('app-lock')).toBeNull());
    expect(await screen.findByRole('heading', { name: words.today })).toBeOnTheScreen();
  });

  test('a face or finger that is not recognised keeps the app locked and says so', async () => {
    withPasscode();
    leftAgo(6);
    answer({ success: false, error: 'authentication_failed' });
    await open(language);
    expect(await screen.findByTestId('app-lock-failed')).toHaveTextContent(words.failed);
    expect(screen.queryByTestId('tab-bar')).toBeNull();
  });

  test('the setting chooses the timeout of this device; off asks for the owner first', async () => {
    withPasscode();
    leftAgo(0);
    answer({ success: false, error: 'user_cancel' });
    await open(language, '/settings/account');
    expect(await screen.findByText(words.setting)).toBeOnTheScreen();
    const off = screen.getByTestId('app-lock-off');
    await fireEvent.press(off);
    await waitFor(() => expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1));
    // Cancelled: still on.
    expect(JSON.parse(items.get('dawwen.lock') ?? '{}')).not.toMatchObject({ override: 'off' });
    await fireEvent.press(screen.getByText(words.one));
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(JSON.parse(items.get('dawwen.lock') ?? '{}')).toMatchObject({ override: 1 }),
    );
    await fireEvent.press(off);
    await waitFor(() =>
      expect(JSON.parse(items.get('dawwen.lock') ?? '{}')).toMatchObject({ override: 'off' }),
    );
    expect(screen.getByText(words.off)).toBeOnTheScreen();
  });

  test('a device without a screen lock cannot lock, and the setting says why', async () => {
    await open(language, '/settings/account');
    expect(await screen.findByTestId('app-lock-unavailable')).toHaveTextContent(words.unavailable, {
      exact: false,
    });
    expect(screen.queryByTestId('app-lock')).toBeNull();
  });
});

test('[F0.4-AC9] a short absence does not lock; 5 minutes in the background does', async () => {
  withPasscode();
  leftAgo(1);
  await open('en-US');
  expect(await screen.findByRole('heading', { name: 'Today' })).toBeOnTheScreen();
  expect(screen.queryByTestId('app-lock')).toBeNull();

  const now = Date.now();
  const clock = jest.spyOn(Date, 'now');
  await move('background');
  // The time it left is in the secure store, for a killed app.
  await waitFor(() =>
    expect(JSON.parse(items.get('dawwen.lock') ?? '{}')).toMatchObject({ backgroundAt: now }),
  );
  clock.mockReturnValue(now + 5 * MIN);
  answer({ success: false, error: 'user_cancel' });
  await move('active');
  expect(await screen.findByTestId('app-lock')).toBeOnTheScreen();
  expect(screen.queryByTestId('tab-bar')).toBeNull();
  clock.mockRestore();
});

test('the app switcher sees a blank cover, never the notes', async () => {
  withPasscode();
  leftAgo(1);
  await open('en-US');
  expect(await screen.findByRole('heading', { name: 'Today' })).toBeOnTheScreen();
  expect(screen.queryByTestId('privacy-cover', { includeHiddenElements: true })).toBeNull();
  await move('inactive');
  expect(screen.getByTestId('privacy-cover', { includeHiddenElements: true })).toBeOnTheScreen();
  await move('active');
  expect(screen.queryByTestId('privacy-cover', { includeHiddenElements: true })).toBeNull();
});

test('a sign-in opens the lock: whoever signed in is the owner', async () => {
  withPasscode();
  items.delete('dawwen.session');
  await open('en-US');
  expect(await screen.findByText('Sign in', { exact: false })).toBeOnTheScreen();
  expect(screen.queryByTestId('app-lock')).toBeNull();
});
