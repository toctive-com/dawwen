// SPDX-License-Identifier: AGPL-3.0-only
// The city setting (E5 F5.6 Behavior 2, T5.6-02): the offline picker, its search, and "use my location", which only
// ever proposes a city of the bundled list. The payload-capture test of F5.6 AC 8 (D-042) is here: whatever the device
// reports, the command carries the city's id and the city's own coordinates, never the fix.
import { CommandError } from '@dawwen/core/errors';
import { updateSettings } from '@dawwen/core/settings';
import { cityById, cityLocation } from '@dawwen/i18n/places';
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import * as Location from 'expo-location';
import { CITY_QUERY, CityPicker, CitySetting } from '../src/location/city-picker';
import { locateCity } from '../src/location/device-location';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('expo-location', () => ({
  Accuracy: { Low: 2 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

/** A fix in Aswan, with all the digits a phone gives. */
const ASWAN_FIX = { latitude: 24.0889123, longitude: 32.8998456 };

type Language = 'ar-EG' | 'en-US';

function speak(language: Language) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
}

function deviceAt(fix: { latitude: number; longitude: number } | 'denied' | 'off') {
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue({
    granted: fix !== 'denied',
  } as Awaited<ReturnType<typeof Location.requestForegroundPermissionsAsync>>);
  const position = jest.mocked(Location.getCurrentPositionAsync);
  if (fix === 'off') position.mockRejectedValue(new Error('Location services are disabled'));
  else if (fix !== 'denied') {
    position.mockResolvedValue({ coords: fix, timestamp: 0 } as Awaited<
      ReturnType<typeof Location.getCurrentPositionAsync>
    >);
  }
}

async function showSetting(
  language: Language,
  locationCity: string | null,
  write?: () => Promise<string>,
) {
  speak(language);
  const { client } = createFakeClient({
    connected: false,
    tables: { user_settings: [{ location_city: locationCity }] },
  });
  if (write) jest.mocked(client.write).mockImplementation(write);
  await render(
    <SyncProvider client={client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction={language === 'ar-EG' ? 'rtl' : 'ltr'}>
            <ToastProvider closeLabel="x" route="/settings">
              <CitySetting />
            </ToastProvider>
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>,
  );
  return client;
}

const row = (id: string) => screen.getByTestId(`city-${id}`);
/** The chosen city says so in the line under its name. */
const isChecked = (id: string) => within(row(id)).queryByText(/· (Selected|مختارة)$/) !== null;
const shownIds = () =>
  within(screen.getByTestId('city-list'))
    .queryAllByTestId(/^city-[a-z]{2}-/)
    .map((found) => (found.props as { testID: string }).testID.slice('city-'.length));

function cityLocationOf(id: string) {
  const city = cityById(id);
  if (!city) throw new Error(`No city ${id}`);
  return cityLocation(city);
}

afterEach(() => jest.clearAllMocks());

describe('the list', () => {
  it('reads the setting from user_settings', () => {
    expect(CITY_QUERY).toBe('SELECT location_city FROM user_settings LIMIT 1');
  });

  it('lists Egypt then abroad, in Arabic, with Cairo checked while nothing is chosen', async () => {
    await showSetting('ar-EG', null);
    expect(screen.getByRole('heading', { name: 'المدينة' })).toBeOnTheScreen();
    expect(screen.getByText('مصر')).toBeOnTheScreen();
    expect(screen.getByText('برّه مصر')).toBeOnTheScreen();
    const ids = shownIds();
    expect(ids[0]).toBe('eg-abu-ramad');
    expect(ids.indexOf('eg-siwa')).toBeLessThan(ids.indexOf('sa-makkah'));
    expect(isChecked('eg-cairo')).toBe(true);
    expect(isChecked('eg-aswan')).toBe(false);
    expect(within(row('eg-cairo')).getByText('القاهرة · مختارة')).toBeOnTheScreen();
  });

  it('checks the stored city', async () => {
    await showSetting('en-US', 'eg-siwa');
    expect(isChecked('eg-siwa')).toBe(true);
    expect(isChecked('eg-cairo')).toBe(false);
    expect(within(row('eg-siwa')).getByText('Matrouh · Selected')).toBeOnTheScreen();
    expect(within(row('eg-sallum')).getByText('Matrouh')).toBeOnTheScreen();
  });

  it('searches in either language and says when nothing matches', async () => {
    await showSetting('en-US', null);
    const search = screen.getByLabelText('Search for a city');
    await act(() => fireEvent.changeText(search, 'اسوان'));
    // The city first, then the towns of its governorate.
    expect(shownIds()).toEqual(['eg-aswan', 'eg-abu-simbel', 'eg-edfu']);
    await act(() => fireEvent.changeText(search, 'sinai'));
    expect(shownIds()).toEqual(
      expect.arrayContaining(['eg-arish', 'eg-el-tor', 'eg-sharm-el-sheikh']),
    );
    expect(screen.queryByText('Outside Egypt')).toBeNull();
    await act(() => fireEvent.changeText(search, 'qqqq'));
    expect(shownIds()).toEqual([]);
    expect(screen.getByText('No city by that name.')).toBeOnTheScreen();
  });

  it('a tap stores the city: its id, its own coordinates and its zone, offline', async () => {
    const client = await showSetting('en-US', null);
    await act(() => fireEvent.press(row('eg-farafra')));
    const farafra = cityById('eg-farafra');
    expect(client.write).toHaveBeenCalledWith(updateSettings, {
      group: 'general',
      patch: {
        location_city: 'eg-farafra',
        location_lat: farafra?.latitude,
        location_lng: farafra?.longitude,
        timezone: 'Africa/Cairo',
      },
    });
  });

  it('a city abroad stores its own zone, and settings.update accepts the patch', async () => {
    const client = await showSetting('en-US', 'eg-cairo');
    await act(() => fireEvent.press(row('ae-dubai')));
    const args = { group: 'general', patch: { ...cityLocationOf('ae-dubai') } };
    expect(args.patch).toMatchObject({ location_city: 'ae-dubai', timezone: 'Asia/Dubai' });
    expect(client.write).toHaveBeenCalledWith(updateSettings, args);
    expect(updateSettings.args.safeParse(args).success).toBe(true);
  });

  it('says why when the command refused the city, such as a settings row that has not synced', async () => {
    await showSetting('en-US', null, () => Promise.reject(new CommandError('E_NOT_FOUND')));
    await act(() => fireEvent.press(row('eg-luxor')));
    expect(await screen.findByText('This item no longer exists.')).toBeOnTheScreen();
  });

  it('says that something went wrong on any other failure', async () => {
    await showSetting('en-US', null, () => Promise.reject(new Error('disk full')));
    await act(() => fireEvent.press(row('eg-luxor')));
    expect(await screen.findByText('Something unexpected went wrong.')).toBeOnTheScreen();
  });
});

describe('use my location', () => {
  it('[F5.6-AC8] proposes the nearest city, and only the city reaches the command', async () => {
    deviceAt(ASWAN_FIX);
    const client = await showSetting('ar-EG', 'eg-cairo');
    await act(() => fireEvent.press(screen.getByText('استخدام موقعي')));
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledWith({
      accuracy: Location.Accuracy.Low,
    });
    const suggestion = await screen.findByTestId('city-suggestion');
    expect(within(suggestion).getByText('أقرب مدينة هي أسوان. نغيّر المدينة؟')).toBeOnTheScreen();
    // Nothing is written before the user agrees.
    expect(client.write).not.toHaveBeenCalled();

    await act(() => fireEvent.press(within(suggestion).getByText('تغيير المدينة')));
    const aswan = cityById('eg-aswan');
    expect(jest.mocked(client.write).mock.calls).toEqual([
      [
        updateSettings,
        {
          group: 'general',
          patch: {
            location_city: 'eg-aswan',
            location_lat: aswan?.latitude,
            location_lng: aswan?.longitude,
            timezone: 'Africa/Cairo',
          },
        },
      ],
    ]);
    // The fix, at any precision finer than the city's two decimals, is in no argument of any write.
    const sent = JSON.stringify(jest.mocked(client.write).mock.calls.map(([, args]) => args));
    expect(sent).toBe(
      JSON.stringify([
        {
          group: 'general',
          patch: {
            location_city: 'eg-aswan',
            location_lat: 24.09,
            location_lng: 32.9,
            timezone: 'Africa/Cairo',
          },
        },
      ]),
    );
    for (const digits of ['24.088', '32.899']) expect(sent).not.toContain(digits);
    expect(screen.queryByTestId('city-suggestion')).toBeNull();
  });

  it('says the city is still right when the device is within 50 km of it', async () => {
    deviceAt({ latitude: 30.0812345, longitude: 31.3012345 });
    const client = await showSetting('en-US', 'eg-cairo');
    await act(() => fireEvent.press(screen.getByText('Use my location')));
    expect(await screen.findByText('Your city is still the right one.')).toBeOnTheScreen();
    expect(client.write).not.toHaveBeenCalled();
  });

  it('"Not now" keeps the city', async () => {
    deviceAt(ASWAN_FIX);
    const client = await showSetting('en-US', 'eg-cairo');
    await act(() => fireEvent.press(screen.getByText('Use my location')));
    await act(() => fireEvent.press(screen.getByText('Not now')));
    expect(screen.queryByTestId('city-suggestion')).toBeNull();
    expect(client.write).not.toHaveBeenCalled();
    expect(isChecked('eg-cairo')).toBe(true);
  });

  it('without permission, the list is the way, and no position is asked for', async () => {
    deviceAt('denied');
    await showSetting('en-US', null);
    await act(() => fireEvent.press(screen.getByText('Use my location')));
    expect(
      await screen.findByText('Without location access, pick the city from the list.'),
    ).toBeOnTheScreen();
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('far from every city of the list, it proposes none and points to the list', async () => {
    // Istanbul: the nearest city of the list is more than 100 km away.
    deviceAt({ latitude: 41.0123456, longitude: 28.9512345 });
    const client = await showSetting('en-US', 'eg-cairo');
    await act(() => fireEvent.press(screen.getByText('Use my location')));
    expect(
      await screen.findByText('No city on the list is near this location. Pick one from the list.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('city-suggestion')).toBeNull();
    expect(client.write).not.toHaveBeenCalled();
  });

  it('names the governorate when two cities share a name: باريس of the New Valley', async () => {
    deviceAt({ latitude: 24.6712345, longitude: 30.6012345 });
    await showSetting('ar-EG', 'eg-cairo');
    await act(() => fireEvent.press(screen.getByText('استخدام موقعي')));
    const suggestion = await screen.findByTestId('city-suggestion');
    expect(
      within(suggestion).getByText('أقرب مدينة هي باريس، الوادي الجديد. نغيّر المدينة؟'),
    ).toBeOnTheScreen();
  });

  it('with location off, it says so', async () => {
    deviceAt('off');
    await showSetting('ar-EG', null);
    await act(() => fireEvent.press(screen.getByText('استخدام موقعي')));
    expect(
      await screen.findByText('تعذّر تحديد الموقع دلوقتي. المدينة ممكن تتختار من القائمة.'),
    ).toBeOnTheScreen();
  });

  it('shows that it is looking while the fix comes', async () => {
    speak('en-US');
    let answer: (value: Awaited<ReturnType<typeof locateCity>>) => void = () => undefined;
    const locate = jest.fn(
      () =>
        new Promise<Awaited<ReturnType<typeof locateCity>>>((resolve) => {
          answer = resolve;
        }),
    );
    const onSelect = jest.fn();
    await render(
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction="ltr">
            <CityPicker selectedId={null} onSelect={onSelect} locate={locate} />
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>,
    );
    await act(() => fireEvent.press(screen.getByText('Use my location')));
    expect(screen.getByText('Finding the nearest city…')).toBeOnTheScreen();
    expect(locate).toHaveBeenCalledWith(null);
    await act(() => answer({ status: 'same' }));
    await waitFor(() => expect(screen.getByText('Use my location')).toBeOnTheScreen());
  });
});

describe('locateCity', () => {
  it('with no city chosen, proposes even the default', async () => {
    deviceAt({ latitude: 30.05, longitude: 31.25 });
    await expect(locateCity(null)).resolves.toEqual({
      status: 'suggest',
      city: cityById('eg-cairo'),
    });
  });
});
