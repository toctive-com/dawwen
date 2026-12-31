// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Time & prayer (E0 F0.9, T0.9-03) on the synced settings, in Arabic and English: today's prayer times at the
// chosen city, the method, the days off, the holidays, the times of the rituals, the weekly review slot and the link to
// quiet hours. The section's D-042 test is here too: whatever the device reports and whatever is changed in the section,
// no write carries more of a place than the city, and the prayer times use the city's coordinates, not the fix.
import { CAIRO, prayerTimes } from '@dawwen/core/prayer';
import { CommandError } from '@dawwen/core/errors';
import { updateSettings } from '@dawwen/core/settings';
import { localDateOf } from '@dawwen/core/zone';
import { createFormat } from '@dawwen/i18n';
import { cityById, cityLocation } from '@dawwen/i18n/places';
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { TimeSection } from '../src/settings/content/time';
import { I18nProvider } from '../src/i18n';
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

/** A fix near Alexandria, with all the digits a phone gives. */
const ALEXANDRIA_FIX = { latitude: 31.2156789, longitude: 29.9553219 };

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

function cityOf(id: string) {
  const city = cityById(id);
  if (!city) throw new Error(`No city ${id}`);
  return city;
}

/** `row` null: the synced settings row has not reached this device yet. */
async function show(
  language: Language,
  row: Partial<Row> | null = {},
  { hasClient = true }: { hasClient?: boolean } = {},
) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({
    tables: { user_settings: row === null ? [] : [{ ...OWNER_ROW, ...row }] },
  });
  await render(
    <SyncProvider {...(hasClient && { client: fake.client })}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction={language === 'ar-EG' ? 'rtl' : 'ltr'}>
            <ToastProvider closeLabel="x" route="/settings/time">
              <TimeSection />
            </ToastProvider>
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>,
  );
  return fake;
}

/** The times of the table as the section writes them, from core/time/prayer itself. */
function expectedTimes(language: Language, place = CAIRO) {
  const timeZone = 'Africa/Cairo';
  const format = createFormat({ locale: language === 'ar-EG' ? 'ar' : 'en', timeZone });
  const times = prayerTimes(localDateOf(new Date(), timeZone), place);
  return (['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map((prayer) =>
    format.time(times[prayer]),
  );
}

const shownTimes = () =>
  (['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map(
    (prayer) => screen.getByTestId(`prayer-${prayer}-time`).props.children as string,
  );

const writes = (client: FakeClient): unknown[] =>
  jest.mocked(client.write).mock.calls.map(([, args]) => args);

/** 10:00 in Cairo, between Sunrise and Dhuhr. Timers still run, so the screen and its promises go on as usual. */
const NOW = new Date('2026-12-31T08:00:00Z');

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, advanceTimers: true });
});

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('the prayer times', () => {
  it('shows today in Cairo before a city is chosen, with the method, in Arabic', async () => {
    await show('ar-EG');
    const part = screen.getByTestId('time-prayer');
    expect(within(part).getByRole('heading', { name: 'مواقيت الصلاة' })).toBeOnTheScreen();
    expect(within(part).getByText('الهيئة المصرية العامة للمساحة')).toBeOnTheScreen();
    expect(within(part).getByText('الجمهور (الشافعي)')).toBeOnTheScreen();
    expect(within(part).getByText('النهارده في القاهرة')).toBeOnTheScreen();
    for (const name of ['الفجر', 'الضهر', 'العصر', 'المغرب', 'العشا']) {
      expect(within(part).getByText(name)).toBeOnTheScreen();
    }
    expect(shownTimes()).toEqual(expectedTimes('ar-EG'));
  });

  it('[F0.9-AC1] with Alexandria chosen, shows the times of core/time/prayer at its coordinates', async () => {
    const alexandria = cityOf('eg-alexandria');
    await show('en-US', cityLocation(alexandria));
    expect(screen.getByText('Today in Alexandria')).toBeOnTheScreen();
    const place = { latitude: alexandria.latitude, longitude: alexandria.longitude };
    expect(shownTimes()).toEqual(expectedTimes('en-US', place));
    expect(shownTimes()).not.toEqual(expectedTimes('en-US'));
  });

  it('marks the next prayer only: Dhuhr at 10:00', async () => {
    await show('en-US');
    const table = screen.getByTestId('time-prayer-table');
    expect(within(table).getAllByText('Next')).toHaveLength(1);
    expect(within(screen.getByTestId('prayer-dhuhr')).getByText('Next')).toBeOnTheScreen();
  });

  it('is today of the chosen city, on its clock, when the time zone follows a trip', async () => {
    // 03:30 on 5 January in Cairo, still 4 January in New York: Fajr of the 5th is next.
    jest.setSystemTime(new Date('2027-01-05T01:30:00Z'));
    const cairo = cityOf('eg-cairo');
    await show('en-US', { ...cityLocation(cairo), timezone: 'America/New_York' });
    const place = { latitude: cairo.latitude, longitude: cairo.longitude };
    const format = createFormat({ locale: 'en', timeZone: 'Africa/Cairo' });
    const times = prayerTimes({ year: 2027, month: 1, day: 5 }, place);
    expect(shownTimes()).toEqual(
      (['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map((p) => format.time(times[p])),
    );
    expect(within(screen.getByTestId('prayer-fajr')).getByText('Next')).toBeOnTheScreen();
  });

  it('hides the table while the religious features are off or not chosen, and keeps the method', async () => {
    await show('en-US', { religious_features_enabled: null });
    expect(screen.queryByTestId('time-prayer-table')).toBeNull();
    expect(
      screen.getByText('Prayer times are hidden: the religious features are off.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Egyptian General Authority of Survey')).toBeOnTheScreen();
  });

  it('hides the table when only the prayer display is off', async () => {
    await show('en-US', { religious_prefs: '{"v":1,"features":{"prayer_display":false}}' });
    expect(screen.queryByTestId('time-prayer-table')).toBeNull();
  });
});

describe('the days off (D-097)', () => {
  it('lists the week from Saturday with none off by default', async () => {
    await show('en-US');
    const part = screen.getByTestId('time-days-off');
    const order = within(part)
      .getAllByTestId(/^day-off-\d$/)
      .map((chip) => (chip.props as { testID: string }).testID.slice('day-off-'.length));
    expect(order).toEqual(['6', '0', '1', '2', '3', '4', '5']);
    expect(within(part).getByText('Saturday')).toBeOnTheScreen();
    expect(within(part).getByText('No days off')).toBeOnTheScreen();
  });

  it('a day off is a workday less in time_prefs.work_days', async () => {
    const { client } = await show('en-US');
    await act(() => fireEvent.press(screen.getByTestId('day-off-5')));
    expect(client.write).toHaveBeenCalledWith(updateSettings, {
      group: 'time_prefs',
      patch: { work_days: [0, 1, 2, 3, 4, 6] },
    });
  });

  it('turning a day off back on adds it again', async () => {
    const { client } = await show('ar-EG', { time_prefs: '{"v":1,"work_days":[0,1,2,3,4]}' });
    expect(screen.queryByText('مفيش أيام إجازة')).toBeNull();
    await act(() => fireEvent.press(screen.getByTestId('day-off-6')));
    expect(writes(client)).toEqual([
      { group: 'time_prefs', patch: { work_days: [0, 1, 2, 3, 4, 6] } },
    ]);
  });

  it('two quick taps both count, before the synced row comes back', async () => {
    const { client } = await show('en-US');
    await act(() => fireEvent.press(screen.getByTestId('day-off-5')));
    await act(() => fireEvent.press(screen.getByTestId('day-off-6')));
    expect(writes(client)).toEqual([
      { group: 'time_prefs', patch: { work_days: [0, 1, 2, 3, 4, 6] } },
      { group: 'time_prefs', patch: { work_days: [0, 1, 2, 3, 4] } },
    ]);
  });

  it('says why when settings.update refuses the change, and shows the stored days again', async () => {
    const { client } = await show('en-US');
    jest.mocked(client.write).mockRejectedValueOnce(new CommandError('E_NOT_FOUND'));
    await act(() => fireEvent.press(screen.getByTestId('day-off-5')));
    expect(await screen.findByText('This item no longer exists.')).toBeOnTheScreen();
    expect(screen.getByText('No days off')).toBeOnTheScreen();
  });

  it('keeps the last workday and says why', async () => {
    const { client } = await show('en-US', { time_prefs: '{"v":1,"work_days":[2]}' });
    await act(() => fireEvent.press(screen.getByTestId('day-off-2')));
    expect(client.write).not.toHaveBeenCalled();
    expect(await screen.findByText('At least one day stays a workday.')).toBeOnTheScreen();
  });
});

describe('the holidays (D-041)', () => {
  it('lists the built-in holidays of the coming year, the Hijri ones with their caveat', async () => {
    await show('en-US');
    const part = screen.getByTestId('time-holidays');
    expect(within(part).getByRole('heading', { name: 'Egyptian holidays' })).toBeOnTheScreen();
    expect(within(part).getByText('Ramadan')).toBeOnTheScreen();
    expect(within(part).getByText('Eid al-Adha')).toBeOnTheScreen();
    const ramadan = within(part).getByTestId('holiday-ramadan');
    expect(
      within(ramadan).getByText(/May move by a day with the moon sighting$/),
    ).toBeOnTheScreen();
    const labour = within(part).getByTestId('holiday-labour_day');
    expect(within(labour).queryByText(/moon/)).toBeNull();
  });

  it('names them in Arabic', async () => {
    await show('ar-EG');
    expect(within(screen.getByTestId('time-holidays')).getByText('عيد الأضحى')).toBeOnTheScreen();
  });
});

describe('the morning brief and closing the day', () => {
  it('a changed time is saved with one tap into planning_prefs', async () => {
    const { client } = await show('en-US');
    const brief = screen.getByTestId('brief-time');
    expect(screen.queryByTestId('brief-time-save')).toBeNull();
    // One hour later: 08:00 → 09:00.
    const [hour] = within(brief).getAllByRole('spinbutton');
    await act(() =>
      fireEvent(hour!, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } }),
    );
    const save = screen.getByTestId('brief-time-save');
    expect(within(save).getByText('Save Morning brief at 9:00 AM')).toBeOnTheScreen();
    expect(client.write).not.toHaveBeenCalled();
    await act(() => fireEvent.press(save));
    expect(writes(client)).toEqual([{ group: 'planning_prefs', patch: { brief_time: '09:00' } }]);
    expect(await screen.findByText('Saved')).toBeOnTheScreen();
  });

  it('shows the stored close-day time', async () => {
    await show('en-US', { planning_prefs: '{"v":1,"close_day_time":"22:15"}' });
    const close = screen.getByTestId('close-day-time');
    const [hour, minute] = within(close).getAllByRole('spinbutton');
    expect(hour!.props['aria-valuenow']).toBe(10);
    expect(minute!.props['aria-valuenow']).toBe(15);
  });
});

describe('the weekly review slot (D-039)', () => {
  it('is Friday after Jumuah by default', async () => {
    await show('en-US');
    expect(screen.getByTestId('time-review-slot').props.children).toBe(
      "Friday, 1 hour 30 minutes after Jumu'ah",
    );
  });

  it('is its fallback time without the religious features, in Arabic', async () => {
    await show('ar-EG', { religious_features_enabled: 0 });
    expect(screen.getByTestId('time-review-slot').props.children).toBe('الجمعة الساعة 2:00 م');
  });
});

it('links quiet hours to Notifications', async () => {
  await show('en-US');
  await act(() => fireEvent.press(screen.getByText('Open Notifications')));
  expect(router.navigate).toHaveBeenCalledWith({
    pathname: '/settings/[section]',
    params: { section: 'notifications' },
  });
});

it('[F0.9-AC9][D-042] from the device location, only the city is written, and the times use its coordinates', async () => {
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValue({ granted: true } as Awaited<
      ReturnType<typeof Location.requestForegroundPermissionsAsync>
    >);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValue({
    coords: ALEXANDRIA_FIX,
    timestamp: 0,
  } as Awaited<ReturnType<typeof Location.getCurrentPositionAsync>>);
  const { client, set } = await show('en-US', { location_city: 'eg-cairo' });

  await act(() => fireEvent.press(screen.getByText('Use my location')));
  const suggestion = await screen.findByTestId('city-suggestion');
  await act(() => fireEvent.press(within(suggestion).getByText('Change city')));
  // Other changes of the section on the way: none of them carries a place.
  await act(() => fireEvent.press(screen.getByTestId('day-off-5')));

  const alexandria = cityOf('eg-alexandria');
  expect(writes(client)).toEqual([
    { group: 'general', patch: cityLocation(alexandria) },
    { group: 'time_prefs', patch: { work_days: [0, 1, 2, 3, 4, 6] } },
  ]);
  expect(cityLocation(alexandria)).toEqual({
    location_city: 'eg-alexandria',
    location_lat: alexandria.latitude,
    location_lng: alexandria.longitude,
    timezone: 'Africa/Cairo',
  });
  const sent = JSON.stringify(writes(client));
  for (const digits of ['31.215', '29.955', '31.2156789', '29.9553219']) {
    expect(sent).not.toContain(digits);
  }

  // The synced row comes back with the city; the table is computed at the city, never at the fix.
  await act(() =>
    set({ tables: { user_settings: [{ ...OWNER_ROW, ...cityLocation(alexandria) }] } }),
  );
  const city = { latitude: alexandria.latitude, longitude: alexandria.longitude };
  expect(shownTimes()).toEqual(expectedTimes('en-US', city));
});

describe('before the synced settings row is on this device', () => {
  it.each([
    ['the row has not synced', null, true],
    ['no sync client yet', {}, false],
  ] as const)(
    '%s: the choices wait and say so, what is only shown stays',
    async (_, row, hasClient) => {
      await show('en-US', row, { hasClient });
      expect(
        screen.getByText(
          'Your city, days off and ritual times can be changed once your settings have synced to this device.',
        ),
      ).toBeOnTheScreen();
      expect(screen.queryByTestId('city-picker')).toBeNull();
      expect(screen.queryByTestId('time-days-off')).toBeNull();
      expect(screen.queryByTestId('time-rituals')).toBeNull();
      expect(screen.getByText('Egyptian General Authority of Survey')).toBeOnTheScreen();
      expect(screen.getByTestId('time-holidays')).toBeOnTheScreen();
      expect(screen.getByTestId('time-open-notifications')).toBeOnTheScreen();
    },
  );

  it('shows the choices once the row arrives', async () => {
    const { set } = await show('ar-EG', null);
    expect(screen.getByTestId('time-waiting')).toBeOnTheScreen();
    await act(() => set({ tables: { user_settings: [OWNER_ROW] } }));
    expect(screen.queryByTestId('time-waiting')).toBeNull();
    expect(screen.getByTestId('city-picker')).toBeOnTheScreen();
    expect(screen.getByTestId('day-off-5')).toBeOnTheScreen();
  });
});
