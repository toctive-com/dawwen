// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Language & region (F0.9, T0.9-02): language, numerals (D-062), theme, time zone, week start (D-036) and day
// boundary (D-037) written through `settings.update`, and the travel question when the device is in another zone.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';
import { regionOf } from '../src/settings/region';
import {
  cityOf,
  deviceZone,
  filterZones,
  isDeclineOver,
  offsetText,
  travelQuestion,
  ZONES,
  zoneChoices,
} from '../src/settings/time-zones';
import { declinedOf } from '../src/settings/travel-prompt';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('../src/settings/time-zones', () => ({
  ...jest.requireActual<object>('../src/settings/time-zones'),
  deviceZone: jest.fn(() => 'Africa/Cairo'),
}));

const CAIRO_ROW = { timezone: 'Africa/Cairo', numerals: 'latn', time_prefs: null };

async function open(
  initialUrl: string,
  {
    language = 'en-US',
    tables = {},
  }: { language?: string; tables?: Record<string, object[]> } = {},
) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({ tables: { user_settings: [CAIRO_ROW], ...tables } });
  jest.mocked(startSync).mockResolvedValue({
    client: fake.client,
    api: { setLocale: jest.fn(() => Promise.resolve()) },
  } as never);
  await renderRouter('./app', { initialUrl });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
  return fake;
}

const radio = (name: string) => screen.getByRole('radio', { name });
const writes = (fake: ReturnType<typeof createFakeClient>) =>
  jest.mocked(fake.client.write).mock.calls.map(([command, args]) => [command.name, args]);

afterEach(() => {
  jest.restoreAllMocks();
});

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest.mocked(deviceZone).mockReturnValue('Africa/Cairo');
});

describe('the settings of the row', () => {
  test('[F0.9-AC7] a fresh owner reads Western digits, Cairo, a Saturday week start and Fajr', () => {
    const fresh = { timezone: 'Africa/Cairo', numerals: 'latn', time_prefs: '{}' };
    expect(regionOf(fresh)).toEqual({
      hasRow: true,
      timeZone: 'Africa/Cairo',
      numerals: 'latn',
      weekStart: 6,
      dayRollover: 'fajr',
    });
    // Before the row arrives, and with values another build wrote, the same defaults.
    expect(regionOf(undefined)).toMatchObject({ hasRow: false, numerals: 'latn', weekStart: 6 });
    expect(
      regionOf({ timezone: 'Mars/Olympus', numerals: 'roman', time_prefs: 'not json' }),
    ).toMatchObject({ timeZone: 'Africa/Cairo', numerals: 'latn', dayRollover: 'fajr' });
    expect(
      regionOf({
        timezone: 'Asia/Dubai',
        numerals: 'arab',
        time_prefs: JSON.stringify({ week_start: 0, day_rollover: 'midnight' }),
      }),
    ).toMatchObject({
      timeZone: 'Asia/Dubai',
      numerals: 'arab',
      weekStart: 0,
      dayRollover: 'midnight',
    });
  });
});

describe('time zones', () => {
  test('[T0.9-02] asks only when the device is in another zone that was not declined', () => {
    const home = { ownerZone: 'Africa/Cairo', declined: null };
    expect(travelQuestion({ ...home, device: 'Asia/Dubai' })).toEqual({
      from: 'Africa/Cairo',
      to: 'Asia/Dubai',
    });
    expect(travelQuestion({ ...home, device: 'Africa/Cairo' })).toBeUndefined();
    expect(travelQuestion({ ...home, device: undefined })).toBeUndefined();
    expect(travelQuestion({ ...home, ownerZone: undefined, device: 'Asia/Dubai' })).toBeUndefined();
    expect(
      travelQuestion({ ...home, declined: 'Asia/Dubai', device: 'Asia/Dubai' }),
    ).toBeUndefined();
    // A no to Dubai is not a no to London.
    expect(travelQuestion({ ...home, declined: 'Asia/Dubai', device: 'Europe/London' })).toEqual({
      from: 'Africa/Cairo',
      to: 'Europe/London',
    });
  });

  test('[T0.9-02] a no lasts until the device is back in the owner zone', () => {
    const trip = { ownerZone: 'Africa/Cairo', declined: 'Asia/Dubai' };
    expect(isDeclineOver({ ...trip, device: 'Asia/Dubai' })).toBe(false);
    expect(isDeclineOver({ ...trip, device: 'Africa/Cairo' })).toBe(true);
    expect(isDeclineOver({ ...trip, declined: null, device: 'Africa/Cairo' })).toBe(false);
    expect(isDeclineOver({ ...trip, device: undefined })).toBe(false);
  });

  test('the picker offers the owner zone and the device zone first, each once, then the list', () => {
    expect(zoneChoices('Asia/Dubai', 'Africa/Cairo').slice(0, 3)).toEqual([
      'Asia/Dubai',
      'Africa/Cairo',
      'Asia/Riyadh',
    ]);
    const choices = zoneChoices('Africa/Cairo', undefined);
    expect(new Set(choices).size).toBe(choices.length);
    expect(choices).toHaveLength(ZONES.length);
    expect(filterZones(ZONES, 'new york')).toEqual(['America/New_York']);
    expect(filterZones(ZONES, 'ASIA dub')).toEqual(['Asia/Dubai']);
    expect(filterZones(ZONES, '  ')).toHaveLength(ZONES.length);
    expect(filterZones(ZONES, 'zzz')).toEqual([]);
  });

  test('a zone reads as its place and its offset, in the digits of the owner', () => {
    const july = new Date('2026-07-15T12:00:00Z');
    const january = new Date('2026-01-15T12:00:00Z');
    const plain = (value: number) => String(value);
    expect(cityOf('America/Los_Angeles')).toBe('Los Angeles');
    expect(cityOf('UTC')).toBe('UTC');
    // Egypt's summer time (D-062 digits aside): +3 in July, +2 in January.
    expect(offsetText('Africa/Cairo', july, plain)).toBe('GMT+3');
    expect(offsetText('Africa/Cairo', january, plain)).toBe('GMT+2');
    expect(offsetText('Asia/Kolkata', july, plain)).toBe('GMT+5:30');
    expect(offsetText('America/New_York', january, plain)).toBe('GMT-5');
    expect(offsetText('UTC', july, plain)).toBe('GMT');
    const arabic = (value: number) => value.toLocaleString('ar-EG-u-nu-arab');
    expect(offsetText('Africa/Cairo', july, arabic)).toBe('GMT+٣');
  });

  test('a declined zone is read from local_kv, and a bad row is no answer', () => {
    expect(declinedOf([])).toBeNull();
    expect(declinedOf([{ id: 'declined_zone', value: '"Asia/Dubai"' }])).toBe('Asia/Dubai');
    expect(declinedOf([{ id: 'declined_zone', value: 'null' }])).toBeNull();
    expect(declinedOf([{ id: 'declined_zone', value: '{' }])).toBeNull();
    expect(declinedOf([{ id: 'active_scope', value: '"Asia/Dubai"' }])).toBeNull();
  });
});

describe('Settings → Language & region', () => {
  test('[T0.9-02] shows the defaults: Western digits, Cairo, Saturday and Fajr', async () => {
    await open('/settings/language');
    expect(radio('English')).toBeChecked();
    expect(radio('Western (123)')).toBeChecked();
    expect(radio('Like the device')).toBeChecked();
    expect(radio('Saturday')).toBeChecked();
    expect(radio('At Fajr')).toBeChecked();
    expect(screen.getByTestId('time-zone-value')).toHaveTextContent(/^Cairo · GMT\+[23]$/);
    // The device is in Cairo too: nothing to offer.
    expect(screen.queryByTestId('time-zone-use-device')).toBeNull();
  });

  test('[T0.9-02] numerals, week start and day boundary are written through settings.update', async () => {
    const fake = await open('/settings/language');
    await fireEvent.press(radio('Arabic-Indic (١٢٣)'));
    await fireEvent.press(radio('Sunday'));
    await fireEvent.press(radio('At midnight'));
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'general', patch: { numerals: 'arab' } }],
      ['settings.update', { group: 'time_prefs', patch: { week_start: 0 } }],
      ['settings.update', { group: 'time_prefs', patch: { day_rollover: 'midnight' } }],
    ]);
  });

  test('[T0.9-02] what another device chose is shown, in the digits it chose', async () => {
    const fake = await open('/settings/language');
    await act(() => {
      fake.set({
        tables: {
          user_settings: [
            {
              timezone: 'Asia/Kolkata',
              numerals: 'arab',
              time_prefs: JSON.stringify({ week_start: 1, day_rollover: 'midnight' }),
            },
          ],
        },
      });
    });
    expect(radio('Arabic-Indic (١٢٣)')).toBeChecked();
    expect(radio('Monday')).toBeChecked();
    expect(radio('At midnight')).toBeChecked();
    expect(screen.getByTestId('time-zone-value')).toHaveTextContent('Kolkata · GMT+٥:٣٠');
  });

  test('[T0.9-02] the language changes the interface and is written for the account', async () => {
    const fake = await open('/settings/language');
    await fireEvent.press(radio('العربية'));
    expect(screen.getByRole('heading', { name: 'اللغة والمنطقة' })).toBeOnTheScreen();
    expect(radio('غربية (123)')).toBeChecked();
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'general', patch: { locale: 'ar' } }],
    ]);
  });

  test('[T0.9-02] a time zone is picked from the sheet with search', async () => {
    const fake = await open('/settings/language');
    await fireEvent.press(screen.getByTestId('time-zone-change'));
    await fireEvent.changeText(screen.getByLabelText('Search time zones'), 'zzz');
    expect(screen.getByText('No time zone matches “zzz”.')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Search time zones'), 'dubai');
    await fireEvent.press(within(screen.getByTestId('time-zone-Asia/Dubai')).getByRole('button'));
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'general', patch: { timezone: 'Asia/Dubai' } }],
    ]);
    expect(screen.queryByLabelText('Search time zones')).toBeNull();
  });

  test('[T0.9-02] the zone of the device is offered, never taken by itself', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/settings/language', {
      tables: { local_kv: [{ id: 'declined_zone', value: '"Asia/Dubai"' }] },
    });
    expect(writes(fake)).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Use this device’s zone (Dubai)' }));
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'general', patch: { timezone: 'Asia/Dubai' } }],
    ]);
  });

  test('a write that fails says so', async () => {
    const fake = await open('/settings/language');
    jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('E_INVALID_ARGS'));
    await fireEvent.press(radio('Sunday'));
    expect(await screen.findByText('Not saved. It can be tried again.')).toBeOnTheScreen();
  });
});

describe('the travel question', () => {
  const arabicTitle = 'في سفر؟ نغيّر التوقيت؟';

  test('[T0.9-02] a device in another zone asks; switching writes the device zone', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today', { language: 'ar-EG' });
    // Unset gender: the neutral form (D-101).
    expect(await screen.findByText(arabicTitle)).toBeOnTheScreen();
    expect(
      screen.getByText(
        'الجهاز ده على توقيت Dubai، ودوّن شغّال بتوقيت Cairo. التذكيرات والخطط بتمشي على توقيت دوّن.',
      ),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('travel-switch'));
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'general', patch: { timezone: 'Asia/Dubai' } }],
    ]);
    expect(screen.queryByText(arabicTitle)).toBeNull();
  });

  test('[T0.9-02] keeping the zone is remembered on this device until it is back home', async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'change') listeners.push(listener);
      return { remove: () => undefined };
    });
    const comeToFront = () =>
      act(() => {
        for (const listener of listeners) listener('active');
      });
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today');
    expect(await screen.findByText('Travelling? Change the time zone?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep Cairo' }));
    expect(screen.queryByText('Travelling? Change the time zone?')).toBeNull();
    expect(fake.client.setDeviceValue).toHaveBeenLastCalledWith('declined_zone', 'Asia/Dubai');
    expect(writes(fake)).toEqual([]);

    // Back in Cairo, the app comes to the front: the no is forgotten, so the next trip asks again.
    jest.mocked(deviceZone).mockReturnValue('Africa/Cairo');
    await comeToFront();
    await waitFor(() =>
      expect(fake.client.setDeviceValue).toHaveBeenLastCalledWith('declined_zone', null),
    );
    jest.mocked(deviceZone).mockReturnValue('Europe/London');
    await comeToFront();
    expect(await screen.findByText('Travelling? Change the time zone?')).toBeOnTheScreen();
  });

  test('[T0.9-02] a zone declined before is not asked about again', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    await open('/today', {
      tables: { local_kv: [{ id: 'declined_zone', value: '"Asia/Dubai"' }] },
    });
    expect(screen.getByRole('heading', { name: 'Today' })).toBeOnTheScreen();
    expect(screen.queryByText('Travelling? Change the time zone?')).toBeNull();
  });

  test('nothing is asked before the settings of the account are on the device', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    await open('/today', { tables: { user_settings: [] } });
    expect(screen.queryByText('Travelling? Change the time zone?')).toBeNull();
  });
});
