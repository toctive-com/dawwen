// SPDX-License-Identifier: AGPL-3.0-only
// The next-prayer chip of the Today header (F5.6 Behavior 6, T5.6-05), in Arabic and English, on fake timers: the
// countdown moves with the clock's minute, screen readers hear it only at the steps of `ANNOUNCE_AT_MINUTES`, the D-038
// gates hide it, and the night when Cairo's clocks jump does not make the countdown an hour wrong.
import { CAIRO, prayerTimes } from '@dawwen/core/prayer';
import { createFormat } from '@dawwen/i18n';
import { cityById, cityLocation } from '@dawwen/i18n/places';
import { announce, DirectionProvider } from '@dawwen/ui';
import { act, render, screen } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { I18nProvider } from '../src/i18n';
import { NextPrayerChip } from '../src/prayer/next-prayer-chip';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('@dawwen/ui', () => ({
  ...jest.requireActual<object>('@dawwen/ui'),
  announce: jest.fn(),
}));

type Language = 'ar-EG' | 'en-US';
type Row = Record<string, unknown>;

const OWNER_ROW: Row = {
  location_city: null,
  location_lat: null,
  location_lng: null,
  numerals: 'latn',
  religious_features_enabled: 1,
  time_prefs: null,
  planning_prefs: null,
  religious_prefs: null,
};

const MINUTE = 60_000;
const ZONE = 'Africa/Cairo';
const asr = prayerTimes({ year: 2026, month: 12, day: 31 }, CAIRO).asr;

async function show(language: Language, row: Partial<Row> | null = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({
    tables: { user_settings: row === null ? [] : [{ ...OWNER_ROW, ...row }] },
  });
  await render(
    <SyncProvider client={fake.client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction={language === 'ar-EG' ? 'rtl' : 'ltr'}>
            <NextPrayerChip />
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>,
  );
  return fake;
}

const chipLabel = () => screen.getByTestId('next-prayer-chip').props['aria-label'] as string;
const chipText = () => screen.getByTestId('next-prayer-chip');

/** Moves the fake clock by whole minutes, running the chip's timer on each. */
async function advanceMinutes(count: number) {
  for (let index = 0; index < count; index += 1) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(MINUTE);
    });
  }
}

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('the chip', () => {
  it('[F5.6-AC5] names the next prayer and the time left, in Arabic', async () => {
    // 90 minutes before Asr on Thursday 31 December 2026, on a minute boundary.
    jest.useFakeTimers({ now: new Date(asr.getTime() - 90 * MINUTE) });
    await show('ar-EG');
    expect(screen.getByText('العصر بعد ساعة ونص')).toBeOnTheScreen();
    const time = createFormat({ locale: 'ar', timeZone: ZONE }).time(asr);
    expect(chipLabel()).toBe(`الصلاة الجاية: العصر الساعة ${time}، بعد ساعة ونص`);
  });

  it('counts down with the minute of the clock, in English', async () => {
    jest.useFakeTimers({ now: new Date(asr.getTime() - 3 * MINUTE - 20_000) });
    await show('en-US');
    // 3 min 20 s left reads as 4 minutes until the minute turns, 20 s later.
    expect(chipText()).toHaveTextContent(/^Asr in 4 min/);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20_000);
    });
    expect(chipText()).toHaveTextContent(/^Asr in 3 min/);
    await advanceMinutes(3);
    // Asr has come: the next one is Maghrib.
    expect(chipText()).toHaveTextContent(/^Maghrib in/);
  });

  it("says Jumu'ah for Friday's Dhuhr", async () => {
    const dhuhr = prayerTimes({ year: 2027, month: 1, day: 1 }, CAIRO).dhuhr;
    jest.useFakeTimers({ now: new Date(dhuhr.getTime() - 30 * MINUTE) });
    await show('en-US');
    expect(chipText()).toHaveTextContent("Jumu'ah in 30 minutes");
  });

  it("uses the chosen city's coordinates", async () => {
    const aswan = cityById('eg-aswan');
    if (!aswan) throw new Error('No Aswan');
    const place = { latitude: aswan.latitude, longitude: aswan.longitude };
    const aswanAsr = prayerTimes({ year: 2026, month: 12, day: 31 }, place).asr;
    jest.useFakeTimers({ now: new Date(aswanAsr.getTime() - 10 * MINUTE) });
    await show('en-US', cityLocation(aswan));
    expect(chipText()).toHaveTextContent('Asr in 10 minutes');
  });
});

describe('the screen reader', () => {
  it('hears the countdown once per step, politely, never at first paint', async () => {
    jest.useFakeTimers({ now: new Date(asr.getTime() - 62 * MINUTE) });
    await show('en-US');
    expect(announce).not.toHaveBeenCalled();
    // 62 → 61: still more than an hour, nothing to say.
    await advanceMinutes(1);
    expect(announce).not.toHaveBeenCalled();
    // 60 minutes left: said once.
    await advanceMinutes(1);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Asr in 1 hour');
    // 59 … 31: the same step, not said again.
    await advanceMinutes(29);
    expect(announce).toHaveBeenCalledTimes(1);
    await advanceMinutes(1);
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith('Asr in 30 minutes');
  });
});

describe('[F5.6-AC5] the gates of D-038', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(asr.getTime() - 90 * MINUTE) });
  });

  it('is hidden with the religious features off, or not answered yet', async () => {
    await show('en-US', { religious_features_enabled: 0 });
    expect(screen.queryByTestId('next-prayer-chip')).toBeNull();
    await show('en-US', { religious_features_enabled: null });
    expect(screen.queryByTestId('next-prayer-chip')).toBeNull();
  });

  it('is hidden with only features.prayer_display off', async () => {
    await show('en-US', {
      religious_prefs: JSON.stringify({ v: 1, features: { prayer_display: false } }),
    });
    expect(screen.queryByTestId('next-prayer-chip')).toBeNull();
  });

  it('stays with only features.prayer_anchors off', async () => {
    await show('en-US', {
      religious_prefs: JSON.stringify({ v: 1, features: { prayer_anchors: false } }),
    });
    expect(screen.getByTestId('next-prayer-chip')).toBeOnTheScreen();
  });

  it('waits for the synced settings instead of flashing in', async () => {
    await show('en-US', null);
    expect(screen.queryByTestId('next-prayer-chip')).toBeNull();
  });
});

describe('the night Cairo moves to summer time (30 April 2027)', () => {
  it('counts the real time to Fajr, an hour less than the wall clock suggests', async () => {
    const fajr = prayerTimes({ year: 2027, month: 4, day: 30 }, CAIRO).fajr;
    // 23:00 on the 29th, winter time. The clocks jump from 00:00 to 01:00.
    jest.useFakeTimers({ now: new Date('2027-04-29T21:00:00Z') });
    await show('en-US');
    const left = Math.ceil((fajr.getTime() - Date.now()) / MINUTE);
    const format = createFormat({ locale: 'en', timeZone: ZONE });
    expect(chipText()).toHaveTextContent(`Fajr in ${format.duration(left)}`);
    // After the jump (01:05 summer time), the countdown has moved by the 65 real minutes, not by 125.
    await advanceMinutes(65);
    expect(chipText()).toHaveTextContent(`Fajr in ${format.duration(left - 65)}`);
  });
});
