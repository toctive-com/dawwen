// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Accessibility & feedback (F0.9, T0.9-14): text size, motion and contrast change the theme of every screen;
// haptics and earcons are kept for the capture screens; all of these stay on this device, while spoken confirmations are
// a setting of the account (`capture_prefs.spoken_confirmations`).
import { CommandError } from '@dawwen/core';
import { createI18n, errorText } from '@dawwen/i18n';
import { COLORS, TEXT, useReducedMotion } from '@dawwen/ui';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AccessibilityInfo, Text } from 'react-native';
import { DEFAULT_PREFS, parsePrefs, readPrefs, resolveFollow } from '../src/accessibility/prefs';
import { useCaptureHaptic } from '../src/accessibility/provider';
import { startSync } from '../src/sync/start';
import { AppThemeProvider } from '../src/theme';
import { files } from './file-system';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const FILE = 'dawwen-accessibility.json';

type Listener = (value: boolean) => void;
let contrastListener: Listener | undefined;

beforeEach(() => {
  files.delete(FILE);
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockResolvedValue(false);
  jest
    .spyOn(AccessibilityInfo, 'addEventListener')
    .mockImplementation((event: string, listener: Listener) => {
      if (event === 'darkerSystemColorsChanged') contrastListener = listener;
      return { remove: () => undefined };
    });
});

afterEach(() => jest.restoreAllMocks());

async function open(language: 'ar-EG' | 'en-US', captureText?: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const user_settings = captureText === undefined ? [] : [{ capture_prefs: captureText }];
  const fake = createFakeClient({ tables: { user_settings } });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: '/settings/accessibility' });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
  return fake;
}

const option = (group: string, name: string) =>
  within(screen.getByTestId(group)).getByRole('radio', { name });
const choose = async (group: string, name: string) => {
  await fireEvent.press(option(group, name));
};
const stored = () => JSON.parse(String(files.get(FILE))) as unknown;

describe('the choices of this device', () => {
  test('a stored file that is missing, broken or from another version opens with the defaults', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('"text"')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{"text_scale":7,"haptics":false,"later":1}')).toEqual({
      ...DEFAULT_PREFS,
      haptics: false,
    });
  });

  test('defaults: the size of the design, motion and contrast as the device says, haptics and earcons on', () => {
    expect(DEFAULT_PREFS).toEqual({
      text_scale: 1,
      reduced_motion: 'system',
      high_contrast: 'system',
      haptics: true,
      earcons: true,
    });
  });

  test.each([
    ['system', true, true],
    ['system', false, false],
    ['on', false, true],
    ['off', true, false],
  ] as const)('%s with the device saying %s means %s', (choice, device, result) => {
    expect(resolveFollow(choice, device)).toBe(result);
  });
});

test('[T0.9-14] the section shows every choice, in Arabic, with the defaults', async () => {
  await open('ar-EG', JSON.stringify({ v: 1 }));
  expect(screen.getByText('حجم الخط')).toBeOnTheScreen();
  expect(option('a11y-text', 'عادي')).toBeChecked();
  expect(option('a11y-motion', 'حسب الجهاز')).toBeChecked();
  expect(option('a11y-contrast', 'حسب الجهاز')).toBeChecked();
  expect(option('a11y-haptics', 'شغّال')).toBeChecked();
  expect(option('a11y-earcons', 'شغّال')).toBeChecked();
  expect(option('a11y-spoken', 'مقفول')).toBeChecked();
  expect(screen.getByTestId('a11y-device-note')).toHaveTextContent(/على الجهاز ده بس/);
});

test('[T0.9-14] a larger text size changes every text at once and stays on the device', async () => {
  await open('en-US');
  const heading = () => screen.getByText('Text size');
  expect(heading()).toHaveStyle({ fontSize: TEXT.label.size.latin });
  await choose('a11y-text', 'Largest');
  expect(heading()).toHaveStyle({ fontSize: Math.round(TEXT.label.size.latin * 1.5) });
  expect(stored()).toMatchObject({ text_scale: 1.5 });
  expect(readPrefs().text_scale).toBe(1.5);
});

test('[T0.9-14] high contrast gives stronger colours, and Off keeps the normal ones when the device asks', async () => {
  await open('en-US');
  const heading = () => screen.getByText('Text size');
  expect(heading()).toHaveStyle({ color: COLORS.light.text });
  await choose('a11y-contrast', 'On');
  expect(heading()).toHaveStyle({ color: COLORS.lightContrast.text });
  await choose('a11y-contrast', 'Off');
  await act(() => contrastListener?.(true));
  expect(heading()).toHaveStyle({ color: COLORS.light.text });
  await choose('a11y-contrast', 'Like the device');
  expect(heading()).toHaveStyle({ color: COLORS.lightContrast.text });
  expect(stored()).toMatchObject({ high_contrast: 'system' });
});

test('[T0.9-14] haptics and earcons are kept on this device; spoken confirmation is written to the account', async () => {
  const fake = await open('en-US', JSON.stringify({ v: 1, spoken_confirmations: true }));
  expect(option('a11y-spoken', 'On')).toBeChecked();
  await choose('a11y-haptics', 'Off');
  await choose('a11y-earcons', 'Off');
  expect(stored()).toMatchObject({ haptics: false, earcons: false });
  expect(fake.client.write).not.toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ group: 'capture_prefs' }),
  );
  await choose('a11y-spoken', 'Off');
  expect(fake.client.write).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'settings.update' }),
    {
      group: 'capture_prefs',
      patch: { spoken_confirmations: false },
    },
  );
});

test('spoken confirmation waits for the first sync: before the row there is nothing to change', async () => {
  const fake = await open('en-US');
  expect(screen.queryByTestId('a11y-spoken')).toBeNull();
  expect(screen.getByTestId('a11y-spoken-waiting')).toHaveTextContent(
    'Available once your settings have synced to this device.',
  );
  await act(() => fake.set({ tables: { user_settings: [{ capture_prefs: '{"v":1}' }] } }));
  expect(option('a11y-spoken', 'Off')).toBeChecked();
});

test('a write that the device refuses says so instead of failing silently', async () => {
  const fake = await open('en-US', JSON.stringify({ v: 1 }));
  jest
    .mocked(fake.client.write)
    .mockRejectedValueOnce(new CommandError('E_NOT_FOUND', ['user_settings']));
  await choose('a11y-spoken', 'On');
  expect(
    await screen.findByText(errorText(createI18n({ locale: 'en' }), 'E_NOT_FOUND')),
  ).toBeOnTheScreen();
});

test('a broken group of the account reads as spoken confirmation off', async () => {
  await open('en-US', '{');
  expect(option('a11y-spoken', 'Off')).toBeChecked();
});

function Probe() {
  const haptic = useCaptureHaptic();
  return (
    <Text testID="probe">
      {JSON.stringify({ reduced: useReducedMotion(), haptic: typeof haptic })}
    </Text>
  );
}

test('[T0.9-14] reduced motion from the file of this device reaches the components before the first paint', async () => {
  files.set(FILE, JSON.stringify({ reduced_motion: 'on', haptics: false }));
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  await render(
    <AppThemeProvider>
      <Probe />
    </AppThemeProvider>,
  );
  // Haptics off still hands the record button a function: `undefined` would give it its own default.
  expect(JSON.parse(String(screen.getByTestId('probe').props.children))).toEqual({
    reduced: true,
    haptic: 'function',
  });
});
