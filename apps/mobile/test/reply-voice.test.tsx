// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Assistant → reply voice (E3 F3.3, T3.3-06): when the agent speaks, with which voice and how fast. The three
// are `ai_prefs` fields of the account, written with `settings.update`; the section waits for the synced row.
import { CommandError } from '@dawwen/core';
import { createI18n, errorText } from '@dawwen/i18n';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

afterEach(() => jest.restoreAllMocks());

/** `aiPrefs` undefined: the settings row has not synced yet. */
async function open(language: 'ar-EG' | 'en-US', aiPrefs?: string, numerals = 'latn') {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const user_settings =
    aiPrefs === undefined ? [] : [{ ai_prefs: aiPrefs, numerals, timezone: 'Africa/Cairo' }];
  const fake = createFakeClient({ tables: { user_settings } });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: '/settings/agent' });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
  return fake;
}

const option = (group: string, name: string) =>
  within(screen.getByTestId(group)).getByRole('radio', { name });
const choose = async (group: string, name: string) => {
  await fireEvent.press(option(group, name));
};
const wrote = (patch: Record<string, unknown>) =>
  [expect.objectContaining({ name: 'settings.update' }), { group: 'ai_prefs', patch }] as const;

/** Written out, not taken from the catalogs, so a wrong entry there fails a test. */
const WORDS = {
  ar: {
    language: 'ar-EG',
    mode: 'الرد بالصوت',
    auto: 'تلقائي',
    always: 'دايمًا',
    never: 'أبدًا',
    voice: 'الصوت',
    defaultVoice: 'صوت دوّن',
    speed: 'سرعة الكلام',
    normal: '1×',
    fast: '1.5×',
  },
  en: {
    language: 'en-US',
    mode: 'Spoken replies',
    auto: 'Automatic',
    always: 'Always',
    never: 'Never',
    voice: 'Voice',
    defaultVoice: "Dawwen's voice",
    speed: 'Speaking speed',
    normal: '1×',
    fast: '1.5×',
  },
} as const;

describe.each(Object.values(WORDS))('in $language', (words) => {
  test('[T3.3-06] a fresh account: automatic, the voice of Dawwen, normal speed', async () => {
    await open(words.language, JSON.stringify({ v: 1 }));
    expect(screen.getByText(words.mode)).toBeOnTheScreen();
    expect(option('reply-voice-mode', words.auto)).toBeChecked();
    expect(option('reply-voice-voice', words.defaultVoice)).toBeChecked();
    expect(option('reply-voice-speed', words.normal)).toBeChecked();
    expect(screen.getByText(words.voice)).toBeOnTheScreen();
    expect(screen.getByText(words.speed)).toBeOnTheScreen();
    // The form of address of this section is T0.9-15; the section is no longer a placeholder.
    expect(screen.queryByTestId('settings-soon')).toBeNull();
  });

  test('[T3.3-06] each choice is written to ai_prefs with settings.update', async () => {
    const fake = await open(words.language, JSON.stringify({ v: 1 }));
    await choose('reply-voice-mode', words.never);
    expect(fake.client.write).toHaveBeenCalledWith(...wrote({ agent_reply_voice: 'never' }));
    await choose('reply-voice-mode', words.always);
    expect(fake.client.write).toHaveBeenCalledWith(...wrote({ agent_reply_voice: 'always' }));
    await choose('reply-voice-speed', words.fast);
    expect(fake.client.write).toHaveBeenCalledWith(...wrote({ tts_speed: 1.5 }));
  });
});

test('[T3.3-06] the speeds are those of playback, 0.8× to 1.5×, in the digits of the account', async () => {
  await open('ar-EG', JSON.stringify({ v: 1, tts_speed: 1.25 }), 'arab');
  const radios = within(screen.getByTestId('reply-voice-speed')).getAllByRole('radio');
  expect(radios.map((radio) => radio.props.accessibilityLabel as string)).toEqual([
    '٠٫٨×',
    '٠٫٩×',
    '١×',
    '١٫١×',
    '١٫٢٥×',
    '١٫٥×',
  ]);
  expect(option('reply-voice-speed', '١٫٢٥×')).toBeChecked();
});

test('a speed written elsewhere between the steps marks no step, says so, and any step writes', async () => {
  const fake = await open('en-US', JSON.stringify({ v: 1, tts_speed: 1.2 }));
  const radios = within(screen.getByTestId('reply-voice-speed')).getAllByRole('radio');
  for (const radio of radios) expect(radio).not.toBeChecked();
  expect(screen.getByTestId('reply-voice-speed-other')).toHaveTextContent(
    'The speed now is 1.2×, which is not one of these.',
  );
  await choose('reply-voice-speed', '1.25×');
  expect(fake.client.write).toHaveBeenCalledWith(...wrote({ tts_speed: 1.25 }));
});

test('choosing the speed that is already stored writes nothing', async () => {
  const fake = await open('en-US', JSON.stringify({ v: 1, tts_speed: 1.1 }));
  expect(screen.queryByTestId('reply-voice-speed-other')).toBeNull();
  await choose('reply-voice-speed', '1.1×');
  expect(fake.client.write).not.toHaveBeenCalled();
});

test('a voice chosen on another device shows, and the default can be chosen again', async () => {
  const fake = await open(
    'en-US',
    JSON.stringify({ v: 1, tts_voice: 'Kore', agent_reply_voice: 'always' }),
  );
  expect(option('reply-voice-mode', 'Always')).toBeChecked();
  expect(option('reply-voice-voice', 'Kore')).toBeChecked();
  await choose('reply-voice-voice', "Dawwen's voice");
  expect(fake.client.write).toHaveBeenCalledWith(...wrote({ tts_voice: null }));
});

test('the choices wait for the first sync: before the row there is nothing to change', async () => {
  const fake = await open('en-US');
  expect(screen.queryByTestId('reply-voice-mode')).toBeNull();
  expect(screen.getByTestId('reply-voice-waiting')).toHaveTextContent(
    'Available once your settings have synced to this device.',
  );
  await act(() => fake.set({ tables: { user_settings: [{ ai_prefs: '{"v":1}' }] } }));
  expect(option('reply-voice-mode', 'Automatic')).toBeChecked();
});

test('a broken group of the account reads as the defaults', async () => {
  await open('en-US', '{');
  expect(option('reply-voice-mode', 'Automatic')).toBeChecked();
  expect(option('reply-voice-speed', '1×')).toBeChecked();
});

test('a write that the device refuses says so instead of failing silently', async () => {
  const fake = await open('en-US', JSON.stringify({ v: 1 }));
  jest
    .mocked(fake.client.write)
    .mockRejectedValueOnce(new CommandError('E_NOT_FOUND', ['user_settings']));
  await choose('reply-voice-mode', 'Never');
  expect(
    await screen.findByText(errorText(createI18n({ locale: 'en' }), 'E_NOT_FOUND')),
  ).toBeOnTheScreen();
});
