// SPDX-License-Identifier: AGPL-3.0-only
// The prayer markers for the calendar view (F5.6 Behavior 6, F4.5; T5.6-05 builds them, T4.5-09 mounts them): a line at
// each prayer of a day column, placed like the grid's blocks, named for screen readers, and shown only with the prayer
// display on (D-038).
import { CAIRO } from '@dawwen/core/prayer';
import { createFormat } from '@dawwen/i18n';
import { DirectionProvider } from '@dawwen/ui';
import { render, screen } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { I18nProvider } from '../src/i18n';
import { DayPrayerMarkers, PrayerMarkers } from '../src/prayer/prayer-markers';
import { prayerMarkers } from '../src/prayer/prayer-model';
import { AppThemeProvider } from '../src/theme';
import { type Hours, slotBox } from '../src/time-grid';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const ZONE = 'Africa/Cairo';
const DAY = '2027-01-01' as const;
const HOURS: Hours = { first: 6, last: 24, height: 60 };

function wrap(children: React.ReactNode, language: 'ar-EG' | 'en-US', row?: object) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({
    tables: {
      user_settings: row
        ? [
            {
              location_city: null,
              location_lat: null,
              location_lng: null,
              numerals: 'latn',
              religious_features_enabled: 1,
              time_prefs: null,
              planning_prefs: null,
              religious_prefs: null,
              ...row,
            },
          ]
        : [],
    },
  });
  return (
    <SyncProvider client={fake.client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction={language === 'ar-EG' ? 'rtl' : 'ltr'}>
            {children}
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>
  );
}

afterEach(() => jest.clearAllMocks());

describe('PrayerMarkers', () => {
  it('draws Dhuhr at 12:00 exactly where the grid puts 12:00', async () => {
    const noon = [
      {
        day: DAY,
        prayer: 'dhuhr' as const,
        at: new Date('2027-01-01T10:00:00Z'),
        minutes: 12 * 60,
      },
    ];
    const plain = createFormat({ locale: 'en', timeZone: ZONE });
    await render(
      wrap(<PrayerMarkers markers={noon} hours={HOURS} formatTime={plain.time} />, 'en-US'),
    );
    // (12 − 6) h × 60 points: the box starts there and the line is at its top.
    expect(screen.getByTestId(`prayer-marker-${DAY}-dhuhr`)).toHaveStyle({ top: 360 });
    expect(screen.getByTestId(`prayer-marker-${DAY}-dhuhr-line`)).toHaveStyle({ top: 0 });
  });

  const markers = prayerMarkers([DAY], CAIRO, ZONE);
  const format = createFormat({ locale: 'en', timeZone: ZONE });

  it('draws a line at each prayer inside the hours, where slotBox puts that minute', async () => {
    await render(
      wrap(<PrayerMarkers markers={markers} hours={HOURS} formatTime={format.time} />, 'en-US'),
    );
    // Fajr is before 06:00 in January: outside the grid's hours.
    expect(screen.queryByTestId(`prayer-marker-${DAY}-fajr`)).toBeNull();
    for (const marker of markers.filter(({ prayer }) => prayer !== 'fajr')) {
      const box = screen.getByTestId(`prayer-marker-${DAY}-${marker.prayer}`);
      expect(box).toHaveStyle({ top: slotBox(marker.minutes, marker.minutes, HOURS).top });
      expect(box.props.pointerEvents).toBe('none');
      // The line itself is at the minute: at the top of a box of no height, not centred on the name beside it.
      expect(box).toHaveStyle({ position: 'absolute', height: 0 });
      const line = screen.getByTestId(`prayer-marker-${DAY}-${marker.prayer}-line`);
      expect(line).toHaveStyle({ position: 'absolute', top: 0 });
      expect(line).not.toHaveStyle({ alignSelf: 'center' });
    }
  });

  it('names each marker with its prayer and time, in Arabic', async () => {
    const arabic = createFormat({ locale: 'ar', timeZone: ZONE });
    await render(
      wrap(
        <PrayerMarkers
          markers={markers}
          hours={{ first: 0, last: 24, height: 40 }}
          formatTime={arabic.time}
        />,
        'ar-EG',
      ),
    );
    const maghrib = markers.find(({ prayer }) => prayer === 'maghrib');
    if (!maghrib) throw new Error('No Maghrib');
    expect(screen.getByLabelText(`المغرب الساعة ${arabic.time(maghrib.at)}`)).toBeOnTheScreen();
    expect(screen.getByTestId(`prayer-marker-${DAY}-fajr`)).toBeOnTheScreen();
  });
});

describe('[F5.6-AC5] DayPrayerMarkers and the gates of D-038', () => {
  it('shows the day with the prayer display on', async () => {
    await render(wrap(<DayPrayerMarkers day={DAY} hours={HOURS} />, 'en-US', {}));
    expect(screen.getByTestId(`prayer-marker-${DAY}-asr`)).toBeOnTheScreen();
  });

  it.each([
    ['the religious features off', { religious_features_enabled: 0 }],
    [
      'only features.prayer_display off',
      { religious_prefs: JSON.stringify({ v: 1, features: { prayer_display: false } }) },
    ],
  ])('shows nothing with %s', async (_, row) => {
    await render(wrap(<DayPrayerMarkers day={DAY} hours={HOURS} />, 'en-US', row));
    expect(screen.queryByTestId(`prayer-marker-${DAY}-asr`)).toBeNull();
  });

  it('keeps them with only features.prayer_anchors off', async () => {
    const row = { religious_prefs: JSON.stringify({ v: 1, features: { prayer_anchors: false } }) };
    await render(wrap(<DayPrayerMarkers day={DAY} hours={HOURS} />, 'en-US', row));
    expect(screen.getByTestId(`prayer-marker-${DAY}-asr`)).toBeOnTheScreen();
  });

  it('shows nothing before the settings have synced', async () => {
    await render(wrap(<DayPrayerMarkers day={DAY} hours={HOURS} />, 'en-US'));
    expect(screen.queryByTestId(`prayer-marker-${DAY}-asr`)).toBeNull();
  });
});
