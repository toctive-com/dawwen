// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Language & region (F0.9, T0.9-02): language, numerals (D-062), theme, time zone, week start (D-036) and day
// boundary (D-037) written through `settings.update`, and the travel question when the device is in another zone.
import { CommandError } from '@dawwen/core';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';
import { refusalOf, regionOf } from '../src/settings/region';
import {
  cityOf,
  deviceZone,
  filterZones,
  offsetText,
  sameZone,
  type TravelFacts,
  travelStep,
  ZONES,
  zoneChoices,
} from '../src/settings/time-zones';
import { seenOf } from '../src/settings/travel-prompt';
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
/** The `local_kv` rows of a device that last settled in `zone`. */
const seenIn = (zone: string) => [{ id: 'seen_zone', value: JSON.stringify(zone) }];
const TITLE = 'Travelling? Change the time zone?';

async function open(
  initialUrl: string,
  {
    language = 'en-US',
    tables = {},
    loading,
  }: {
    language?: string;
    tables?: Record<string, object[]>;
    loading?: readonly string[];
  } = {},
) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({
    tables: { user_settings: [CAIRO_ROW], ...tables },
    ...(loading && { loading }),
  });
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
      bareHourPolicy: 'waking_window',
      lastWorkDay: 5,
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
  test('[T0.9-02] asks only when this device moved since it settled, and the owner zone is elsewhere', () => {
    const home: TravelFacts = {
      ownerZone: 'Africa/Cairo',
      device: 'Africa/Cairo',
      seen: 'Africa/Cairo',
    };
    expect(travelStep(home)).toEqual({ kind: 'none' });
    expect(travelStep({ ...home, device: 'Asia/Dubai' })).toEqual({
      kind: 'ask',
      from: 'Africa/Cairo',
      to: 'Asia/Dubai',
    });
    // The first run settles where the device is, without asking.
    expect(travelStep({ ...home, device: 'Asia/Dubai', seen: null })).toEqual({
      kind: 'settle',
      zone: 'Asia/Dubai',
    });
    // Moved to where the owner already is: settled, nothing to ask.
    expect(travelStep({ ...home, ownerZone: 'Asia/Dubai', device: 'Asia/Dubai' })).toEqual({
      kind: 'settle',
      zone: 'Asia/Dubai',
    });
    // Not moved, whatever the owner zone is now: nothing.
    expect(travelStep({ ...home, ownerZone: 'Asia/Dubai' })).toEqual({ kind: 'none' });
    expect(travelStep({ ...home, device: undefined })).toEqual({ kind: 'none' });
    // Moved, but the account's zone is not on the device yet: wait.
    expect(travelStep({ ...home, ownerZone: undefined, device: 'Asia/Dubai' })).toEqual({
      kind: 'none',
    });
  });

  test('[T0.9-02] two devices never ask each other back and forth', () => {
    // The phone flies to Dubai; the laptop stays in Cairo. Both settled in Cairo.
    let owner = 'Africa/Cairo';
    let phoneSeen = 'Africa/Cairo';
    const laptopSeen = 'Africa/Cairo';
    const phone = () => travelStep({ ownerZone: owner, device: 'Asia/Dubai', seen: phoneSeen });
    const laptop = () => travelStep({ ownerZone: owner, device: 'Africa/Cairo', seen: laptopSeen });

    expect(phone()).toMatchObject({ kind: 'ask', to: 'Asia/Dubai' });
    // The owner switches on the phone, which settles in Dubai.
    owner = 'Asia/Dubai';
    phoneSeen = 'Asia/Dubai';
    expect(phone()).toEqual({ kind: 'none' });
    // The laptop gets the new zone by sync. It did not move, so it asks nothing.
    expect(laptop()).toEqual({ kind: 'none' });
    expect(phone()).toEqual({ kind: 'none' });
  });

  test('aliases of one zone are one zone', () => {
    expect(sameZone('Asia/Calcutta', 'Asia/Kolkata')).toBe(true);
    expect(sameZone('Egypt', 'Africa/Cairo')).toBe(true);
    expect(sameZone('Asia/Dubai', 'Africa/Cairo')).toBe(false);
    expect(
      travelStep({ ownerZone: 'Africa/Cairo', device: 'Egypt', seen: 'Africa/Cairo' }),
    ).toEqual({
      kind: 'none',
    });
  });

  test('the picker offers the owner zone and the device zone first, each once, then the list', () => {
    expect(zoneChoices('Asia/Dubai', 'Africa/Cairo').slice(0, 3)).toEqual([
      'Asia/Dubai',
      'Africa/Cairo',
      'Asia/Riyadh',
    ]);
    // An alias of a listed zone is not listed twice.
    expect(
      zoneChoices('Egypt', 'Asia/Kolkata').filter((zone) => sameZone(zone, 'Africa/Cairo')),
    ).toEqual(['Egypt']);
    expect(
      zoneChoices('Egypt', 'Asia/Calcutta').filter((zone) => zone.includes('Kolkata')),
    ).toEqual([]);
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

  test('the settled zone is read from local_kv, and a bad row is nothing seen', () => {
    expect(seenOf([])).toBeNull();
    expect(seenOf(seenIn('Asia/Dubai'))).toBe('Asia/Dubai');
    expect(seenOf([{ id: 'seen_zone', value: 'null' }])).toBeNull();
    expect(seenOf([{ id: 'seen_zone', value: '{' }])).toBeNull();
    expect(seenOf([{ id: 'seen_zone', value: '42' }])).toBeNull();
    expect(seenOf([{ id: 'active_scope', value: '"Asia/Dubai"' }])).toBeNull();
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

  test('[T2.4-10] a bare hour reads by waking hours by default, and "always ask" is written to time_prefs', async () => {
    const fake = await open('/settings/language');
    expect(radio('By waking hours')).toBeChecked();
    expect(screen.getByText(/From 7 to 11 it takes the nearer of the two/)).toBeOnTheScreen();
    await fireEvent.press(radio('Always ask'));
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'time_prefs', patch: { bare_hour_policy: 'ask' } }],
    ]);
    await act(() => {
      fake.set({
        tables: {
          user_settings: [
            { ...CAIRO_ROW, time_prefs: JSON.stringify({ bare_hour_policy: 'ask' }) },
          ],
        },
      });
    });
    expect(radio('Always ask')).toBeChecked();
    expect(screen.getByText(/Dawwen always asks: morning or evening\?/)).toBeOnTheScreen();
  });

  test('[T2.4-10] «آخر الأسبوع» names the last workday of the week, and «آخر الشهر» the last day', async () => {
    const fake = await open('/settings/language');
    // Every day a workday, the week from Saturday: Friday (D-097, D-098).
    expect(screen.getByTestId('week-end')).toHaveTextContent(
      /The last workday of the week: Friday$/,
    );
    expect(screen.getByTestId('month-end')).toHaveTextContent(/The last day of the month$/);
    await act(() => {
      fake.set({
        tables: {
          user_settings: [
            { ...CAIRO_ROW, time_prefs: JSON.stringify({ work_days: [0, 1, 2, 3, 4] }) },
          ],
        },
      });
    });
    expect(screen.getByTestId('week-end')).toHaveTextContent(
      /The last workday of the week: Thursday$/,
    );
  });

  test('[T2.4-10] the readings of time_prefs in Arabic, in MSA labels', async () => {
    await open('/settings/language', { language: 'ar-EG' });
    expect(radio('حسب ساعات الصحيان')).toBeChecked();
    expect(radio('اسأل دايمًا')).not.toBeChecked();
    expect(screen.getByLabelText('الساعة من غير ص أو م')).toBeOnTheScreen();
    expect(screen.getByTestId('week-end')).toHaveTextContent(/آخر يوم عمل في الأسبوع: الجمعة$/);
    expect(screen.getByTestId('month-end')).toHaveTextContent(/آخر يوم في الشهر$/);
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
    const fake = await open('/settings/language', { tables: { local_kv: seenIn('Asia/Dubai') } });
    expect(writes(fake)).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Use this device’s zone (Dubai)' }));
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'general', patch: { timezone: 'Asia/Dubai' } }],
    ]);
  });

  test('an alias of the owner zone is not offered as the device zone', async () => {
    jest.mocked(deviceZone).mockReturnValue('Egypt');
    await open('/settings/language', { tables: { local_kv: seenIn('Egypt') } });
    expect(screen.queryByTestId('time-zone-use-device')).toBeNull();
  });

  test('[T0.9-02] the device zone offered follows the device when the app comes to the front', async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'change') listeners.push(listener);
      return { remove: () => undefined };
    });
    await open('/settings/language', { tables: { local_kv: seenIn('Africa/Cairo') } });
    expect(screen.queryByTestId('time-zone-use-device')).toBeNull();
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    await act(() => {
      for (const listener of listeners) listener('active');
    });
    expect(
      screen.getByRole('button', { name: 'Use this device’s zone (Dubai)' }),
    ).toBeOnTheScreen();
  });

  test('[T0.9-02] a write the device refuses says why, and the choice stays as it was', async () => {
    const fake = await open('/settings/language');
    jest.mocked(fake.client.write).mockRejectedValueOnce(new CommandError('E_INVALID_ARGS'));
    await fireEvent.press(radio('Sunday'));
    expect(
      await screen.findByText(
        'The change could not be saved: some of the details are not valid. Please check them.',
      ),
    ).toBeOnTheScreen();
    expect(radio('Saturday')).toBeChecked();
  });

  test('a write that fails for another reason says so too', async () => {
    const fake = await open('/settings/language');
    jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(radio('At midnight'));
    expect(
      await screen.findByText(
        'Something went wrong on our side. Please try again in a little while.',
      ),
    ).toBeOnTheScreen();
  });

  test('[T0.9-02] the synced choices wait for the settings row; language and theme do not', async () => {
    const fake = await open('/settings/language', { tables: { user_settings: [] } });
    expect(screen.getByTestId('region-waiting')).toHaveTextContent(
      'Available once your settings have synced to this device.',
    );
    for (const name of ['Western (123)', 'Saturday', 'At Fajr']) {
      expect(screen.queryByRole('radio', { name })).toBeNull();
    }
    expect(screen.queryByTestId('time-zone')).toBeNull();
    expect(radio('English')).toBeChecked();
    expect(radio('Like the device')).toBeChecked();
    expect(writes(fake)).toEqual([]);

    // The first sync brings the row: the choices appear, and a choice is written.
    await act(() => {
      fake.set({ tables: { user_settings: [CAIRO_ROW] } });
    });
    expect(screen.queryByTestId('region-waiting')).toBeNull();
    await fireEvent.press(radio('At midnight'));
    expect(writes(fake)).toEqual([
      ['settings.update', { group: 'time_prefs', patch: { day_rollover: 'midnight' } }],
    ]);
  });

  test('a refusal reads as its code, anything else as an internal error', () => {
    expect(refusalOf(new CommandError('E_NOT_FOUND'))).toBe('E_NOT_FOUND');
    expect(refusalOf(new Error('E_NOT_FOUND'))).toBe('E_INTERNAL');
    expect(refusalOf('nope')).toBe('E_INTERNAL');
  });
});

describe('the travel question', () => {
  const arabicTitle = 'في سفر؟ نغيّر التوقيت؟';
  const comeToFrontWith = () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'change') listeners.push(listener);
      return { remove: () => undefined };
    });
    return (zone: string) => {
      jest.mocked(deviceZone).mockReturnValue(zone);
      return act(() => {
        for (const listener of listeners) listener('active');
      });
    };
  };

  test('[T0.9-02] a device that moved asks; switching writes the device zone and settles there', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today', {
      language: 'ar-EG',
      tables: { local_kv: seenIn('Africa/Cairo') },
    });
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
    expect(fake.client.setDeviceValue).toHaveBeenLastCalledWith('seen_zone', 'Asia/Dubai');
    expect(screen.queryByText(arabicTitle)).toBeNull();
  });

  test('[T0.9-02] switching that the device refuses says why', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today', { tables: { local_kv: seenIn('Africa/Cairo') } });
    jest.mocked(fake.client.write).mockRejectedValueOnce(new CommandError('E_NOT_FOUND'));
    await fireEvent.press(await screen.findByTestId('travel-switch'));
    expect(await screen.findByText('This item no longer exists.')).toBeOnTheScreen();
  });

  test('[T0.9-02] the question stays until the answer is stored on the device, and a failed store says why', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today', { tables: { local_kv: seenIn('Africa/Cairo') } });
    jest.mocked(fake.client.setDeviceValue).mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Keep Cairo' }));
    expect(
      await screen.findByText(
        'Something went wrong on our side. Please try again in a little while.',
      ),
    ).toBeOnTheScreen();
    // Nothing stored, so the move is still unanswered: a reload now would ask it again.
    expect(screen.getByText(TITLE)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep Cairo' }));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  test('[T0.9-02] keeping the zone settles the device; the way home and the next trip ask again', async () => {
    const comeToFront = comeToFrontWith();
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today', { tables: { local_kv: seenIn('Africa/Cairo') } });
    expect(await screen.findByText(TITLE)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep Cairo' }));
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(fake.client.setDeviceValue).toHaveBeenLastCalledWith('seen_zone', 'Asia/Dubai');
    expect(writes(fake)).toEqual([]);

    // Still in Dubai: nothing more.
    await comeToFront('Asia/Dubai');
    expect(screen.queryByText(TITLE)).toBeNull();
    // Back in Cairo, where the owner is: settled without a question.
    await comeToFront('Africa/Cairo');
    await waitFor(() =>
      expect(fake.client.setDeviceValue).toHaveBeenLastCalledWith('seen_zone', 'Africa/Cairo'),
    );
    expect(screen.queryByText(TITLE)).toBeNull();
    // The same trip again, in the same run of the app: asked again.
    await comeToFront('Asia/Dubai');
    expect(await screen.findByText(TITLE)).toBeOnTheScreen();
  });

  test('[T0.9-02] the zone changed on another device is no question on one that did not move', async () => {
    const fake = await open('/today', { tables: { local_kv: seenIn('Africa/Cairo') } });
    await act(() => {
      fake.set({ tables: { user_settings: [{ ...CAIRO_ROW, timezone: 'Asia/Dubai' }] } });
    });
    expect(screen.getByRole('heading', { name: 'Today' })).toBeOnTheScreen();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(fake.client.setDeviceValue).not.toHaveBeenCalled();
  });

  test('[T0.9-02] a device that settled where it is does not flash the question while local_kv loads', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today', {
      tables: { local_kv: seenIn('Asia/Dubai') },
      loading: ['local_kv'],
    });
    // The settings row is there, the stored zone not yet: nothing is decided.
    expect(screen.getByRole('heading', { name: 'Today' })).toBeOnTheScreen();
    expect(screen.queryByText(TITLE)).toBeNull();
    await act(() => {
      fake.set({ loading: false });
    });
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(fake.client.setDeviceValue).not.toHaveBeenCalled();
  });

  test('[T0.9-02] a device that moved is asked once local_kv has loaded, not settled before it', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today', {
      tables: { local_kv: seenIn('Africa/Cairo') },
      loading: ['local_kv'],
    });
    expect(screen.queryByText(TITLE)).toBeNull();
    // An empty answer while loading is not a first run: nothing is settled.
    expect(fake.client.setDeviceValue).not.toHaveBeenCalled();
    await act(() => {
      fake.set({ loading: false });
    });
    expect(await screen.findByText(TITLE)).toBeOnTheScreen();
  });

  test('[T0.9-02] the first run settles where the device is, without asking', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    const fake = await open('/today');
    await waitFor(() =>
      expect(fake.client.setDeviceValue).toHaveBeenCalledWith('seen_zone', 'Asia/Dubai'),
    );
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  test('nothing is asked before the settings of the account are on the device', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    await open('/today', { tables: { user_settings: [], local_kv: seenIn('Africa/Cairo') } });
    expect(screen.queryByText(TITLE)).toBeNull();
  });
});

describe('the texts read the account', () => {
  test('[T0.9-02] Arabic-Indic digits reach every text of the app (D-062)', async () => {
    const fake = await open('/settings', { tables: { local_kv: seenIn('Africa/Cairo') } });
    const search = screen.getByLabelText('Search settings');
    await fireEvent.changeText(search, 'prayer');
    expect(screen.getByTestId('settings-search-result')).toHaveTextContent('2 results');
    await act(() => {
      fake.set({ tables: { user_settings: [{ ...CAIRO_ROW, numerals: 'arab' }] } });
    });
    expect(screen.getByTestId('settings-search-result')).toHaveTextContent('٢ results');
  });

  test('[T0.9-02] the form of address of the account words the question (D-101)', async () => {
    jest.mocked(deviceZone).mockReturnValue('Asia/Dubai');
    await open('/today', {
      language: 'ar-EG',
      tables: {
        user_settings: [{ ...CAIRO_ROW, address_gender: 'f' }],
        local_kv: seenIn('Africa/Cairo'),
      },
    });
    expect(await screen.findByText('إنتي مسافرة؟ نغيّر التوقيت؟')).toBeOnTheScreen();
  });
});
