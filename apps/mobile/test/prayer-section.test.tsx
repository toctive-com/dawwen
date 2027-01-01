// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Prayer & seasons «الصلاة والمواسم» (F5.6 Behavior 7, T5.6-05), in Arabic and English: a link to the
// switches of T0.9-13 instead of copies of them, the city, today's table, and the values of the prayer features
// (buffers, the Jumu'ah block, the quiet after the adhan) written through `settings.update`. With the religious features
// off the values are hidden, not deleted (D-038).
import { updateSettings } from '@dawwen/core/settings';
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { I18nProvider } from '../src/i18n';
import { PrayerSection } from '../src/settings/content/prayer';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, type FakeClient, SyncProvider } from './sync-client';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));
jest.mock('expo-location', () => ({
  Accuracy: { Low: 2 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

type Language = 'ar-EG' | 'en-US';
type Row = Record<string, unknown>;

const OWNER_ROW: Row = {
  location_city: null,
  location_lat: null,
  location_lng: null,
  timezone: 'Africa/Cairo',
  numerals: 'latn',
  religious_features_enabled: 1,
  time_prefs: null,
  planning_prefs: null,
  religious_prefs: null,
};

async function show(language: Language, row: Partial<Row> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({ tables: { user_settings: [{ ...OWNER_ROW, ...row }] } });
  await render(
    <SyncProvider client={fake.client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction={language === 'ar-EG' ? 'rtl' : 'ltr'}>
            <ToastProvider closeLabel="x" route="/settings/prayer">
              <PrayerSection />
            </ToastProvider>
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>,
  );
  return fake;
}

const writes = (client: FakeClient): unknown[] =>
  jest.mocked(client.write).mock.calls.map(([command, args]) => {
    expect(command).toBe(updateSettings);
    return args;
  });

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-31T08:00:00Z'), advanceTimers: true });
});

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('the page', () => {
  it('links to the religious switches instead of repeating them, in Arabic', async () => {
    await show('ar-EG');
    const part = screen.getByTestId('prayer-switches');
    expect(within(part).getByRole('heading', { name: 'المزايا الدينية' })).toBeOnTheScreen();
    expect(screen.queryByRole('switch')).toBeNull();
    await act(() =>
      fireEvent.press(within(part).getByRole('button', { name: 'فتح الوقت والصلاة' })),
    );
    expect(router.navigate).toHaveBeenCalledWith({
      pathname: '/settings/[section]',
      params: { section: 'time' },
    });
  });

  it("has the city, the method and today's table", async () => {
    await show('en-US');
    expect(screen.getByTestId('city-picker')).toBeOnTheScreen();
    expect(screen.getByText('Egyptian General Authority of Survey')).toBeOnTheScreen();
    expect(screen.getByTestId('time-prayer-table')).toBeOnTheScreen();
  });

  it('shows the stored values, with 15 minutes per prayer and a 60-minute Jumuʿah block by default', async () => {
    await show('en-US', {
      religious_prefs: JSON.stringify({
        v: 1,
        prayer_buffer_min: { asr: 20 },
        prayer_quiet_min: 0,
      }),
    });
    expect(screen.getByTestId('prayer-buffer-fajr-value')).toHaveTextContent('15 minutes');
    expect(screen.getByTestId('prayer-buffer-asr-value')).toHaveTextContent('20 minutes');
    expect(screen.getByTestId('prayer-jumuah-minutes-value')).toHaveTextContent('1 hour');
    expect(screen.getByTestId('prayer-quiet-minutes-value')).toHaveTextContent('Off');
  });
});

describe('changing a value', () => {
  it('writes one prayer buffer, a step of 5 minutes at a time', async () => {
    const { client } = await show('en-US');
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'More Asr' })));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'More Asr' })));
    expect(screen.getByTestId('prayer-buffer-asr-value')).toHaveTextContent('25 minutes');
    expect(writes(client)).toEqual([
      { group: 'religious_prefs', patch: { prayer_buffer_min: { asr: 20 } } },
      { group: 'religious_prefs', patch: { prayer_buffer_min: { asr: 25 } } },
    ]);
  });

  it('writes the Jumuʿah block and the quiet minutes, and turns the quiet off at 0', async () => {
    const { client } = await show('en-US', {
      religious_prefs: JSON.stringify({ v: 1, prayer_quiet_min: 5 }),
    });
    await act(() => fireEvent.press(screen.getByRole('button', { name: "Less Jumu'ah block" })));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Less Quiet time' })));
    expect(screen.getByTestId('prayer-quiet-minutes-value')).toHaveTextContent('Off');
    expect(writes(client)).toEqual([
      { group: 'religious_prefs', patch: { jumuah_block_min: 55 } },
      { group: 'religious_prefs', patch: { prayer_quiet_min: 0 } },
    ]);
  });

  it('stops at the ends: 0 for a buffer, 15 for the Jumuʿah block, 240 at most', async () => {
    const { client } = await show('en-US', {
      religious_prefs: JSON.stringify({
        v: 1,
        prayer_buffer_min: { fajr: 0, isha: 240 },
        jumuah_block_min: 15,
      }),
    });
    expect(screen.getByRole('button', { name: 'Less Fajr' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'More Isha' })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Less Jumu'ah block" })).toBeDisabled();
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Less Fajr' })));
    expect(client.write).not.toHaveBeenCalled();
  });
});

describe('[F5.6-AC5] the switches of D-038', () => {
  it('hides the values, and the table, with the religious features off', async () => {
    await show('en-US', { religious_features_enabled: 0 });
    expect(screen.getByTestId('prayer-switches-state')).toHaveTextContent(
      /The religious features are off/,
    );
    expect(screen.queryByTestId('prayer-buffers')).toBeNull();
    expect(screen.queryByTestId('prayer-jumuah')).toBeNull();
    expect(screen.queryByTestId('time-prayer-table')).toBeNull();
  });

  it('says which values are not used while their feature is off', async () => {
    await show('en-US', {
      religious_prefs: JSON.stringify({
        v: 1,
        features: { prayer_anchors: false, jumuah_block: false },
      }),
    });
    expect(
      within(screen.getByTestId('prayer-buffers')).getByText(/Prayer anchors are off/),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('prayer-jumuah')).getByText(/The Jumu'ah block is off/),
    ).toBeOnTheScreen();
    // The display is still on: the table stays.
    expect(screen.getByTestId('time-prayer-table')).toBeOnTheScreen();
  });
});
