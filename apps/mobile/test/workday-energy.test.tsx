// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Workday & energy (F0.9, T0.9-04; D-097), in Arabic and English: a fresh owner's week and energy, and the
// hourly energy profile of F5.5 written with `settings.update {group:'planning_prefs'}` from a preset or painted by
// hour. The work-week control itself is tested in workday-section.test.tsx (T2.4-10).
import { ENERGY_PRESETS, type EnergyLevel } from '@dawwen/core';
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { WorkdaySection } from '../src/settings/content/workday';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, type FakeClient, SyncProvider } from './sync-client';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
type Row = Record<string, unknown>;

const SETTINGS: Row = {
  timezone: 'Africa/Cairo',
  numerals: 'latn',
  time_prefs: null,
  planning_prefs: null,
};

async function show(language: Language, settings: Row = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({
    tables: { user_settings: [{ ...SETTINGS, ...settings }], workspaces: [] },
  });
  await render(
    <SyncProvider client={fake.client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction={language === 'ar-EG' ? 'rtl' : 'ltr'}>
            <ToastProvider closeLabel="x" route="/settings/workday">
              <WorkdaySection />
            </ToastProvider>
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>,
  );
  return fake;
}

const writes = (client: FakeClient) =>
  jest.mocked(client.write).mock.calls.map(([command, args]) => [command.name, args]);

const hour = (value: number) => screen.getByTestId(`energy-hour-${String(value)}`);
const preset = (name: string) => screen.getByRole('checkbox', { name });

afterEach(() => {
  jest.clearAllMocks();
});

test('[F0.9-AC11] a fresh owner sees all 7 days at 09:00–21:00 and the usual energy, in Arabic', async () => {
  await show('ar-EG');
  const mine = screen.getByTestId('workday-mine');
  for (const day of [0, 1, 2, 3, 4, 5, 6]) {
    expect(within(mine).getByTestId(`work-week-day-${String(day)}`)).toBeChecked();
    expect(within(mine).getByTestId(`work-week-hours-${String(day)}-value`)).toHaveTextContent(
      '9:00 ص – 9:00 م',
    );
  }
  const energy = screen.getByTestId('workday-energy');
  expect(within(energy).getByRole('heading', { name: 'الطاقة على مدار اليوم' })).toBeOnTheScreen();
  expect(preset('عادي')).toBeChecked();
  expect(preset('صباحي')).not.toBeChecked();
  expect(within(energy).queryByText('مخصص')).toBeNull();
  // Each hour says its level in words (F5.5 AC5), not only in colour: its name is what it shows (WCAG 2.5.3).
  expect(hour(10)).toHaveAccessibleName('10:00 ص عالية');
  expect(hour(14)).toHaveAccessibleName('2:00 م قليلة');
  expect(hour(3)).toHaveAccessibleName('3:00 ص راحة');
  expect(
    within(screen.getByTestId('energy-summary')).getByText('10:00 ص – 1:00 م: عالية'),
  ).toBeOnTheScreen();
  expect(screen.queryByTestId('energy-save')).toBeNull();
});

test('[T0.9-04] the hours run in the order of the day, from midnight to 23:00', async () => {
  await show('en-US');
  const cells = screen.getAllByTestId(/^energy-hour-\d+$/);
  expect(cells.map((cell) => cell.props.testID as string)).toEqual(
    Array.from({ length: 24 }, (_, index) => `energy-hour-${String(index)}`),
  );
  expect(cells[0]).toHaveAccessibleName('12:00 AM Off');
  expect(cells[23]).toHaveAccessibleName('11:00 PM Off');
});

test('[T0.9-04] a preset is a draft until saved as one settings.update of planning_prefs', async () => {
  const fake = await show('en-US');
  await fireEvent.press(preset('Morning person'));
  expect(preset('Morning person')).toBeChecked();
  expect(preset('Usual')).not.toBeChecked();
  expect(hour(8)).toHaveAccessibleName('8:00 AM High');
  expect(writes(fake.client)).toEqual([]);

  await fireEvent.press(screen.getByTestId('energy-save'));
  expect(writes(fake.client)).toEqual([
    [
      'settings.update',
      { group: 'planning_prefs', patch: { energy_profile: [...ENERGY_PRESETS.morning] } },
    ],
  ]);
  expect(await screen.findByText('Energy profile saved')).toBeOnTheScreen();
  expect(screen.queryByTestId('energy-save')).toBeNull();
});

test('[T0.9-04] painting hours with a level makes a custom profile', async () => {
  const fake = await show('en-US');
  await fireEvent.press(screen.getByRole('radio', { name: 'Low' }));
  await fireEvent.press(hour(21));
  await fireEvent.press(hour(22));
  expect(hour(22)).toHaveAccessibleName('10:00 PM Low');
  expect(screen.getByText('Custom')).toBeOnTheScreen();
  expect(preset('Usual')).not.toBeChecked();
  expect(
    within(screen.getByTestId('energy-summary')).getByText('9:00 PM – 11:00 PM: Low'),
  ).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('energy-save'));
  const expected: EnergyLevel[] = [...ENERGY_PRESETS.usual];
  expected[21] = 'low';
  expected[22] = 'low';
  expect(writes(fake.client)).toEqual([
    ['settings.update', { group: 'planning_prefs', patch: { energy_profile: expected } }],
  ]);
});

test('painting an hour back to what is stored leaves nothing to save, and discard drops a draft', async () => {
  const fake = await show('en-US');
  await fireEvent.press(screen.getByRole('radio', { name: 'Off' }));
  await fireEvent.press(hour(9));
  expect(screen.getByTestId('energy-save')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('radio', { name: 'Medium' }));
  await fireEvent.press(hour(9));
  expect(screen.queryByTestId('energy-save')).toBeNull();

  await fireEvent.press(preset('Night owl'));
  await fireEvent.press(screen.getByTestId('energy-discard'));
  expect(preset('Usual')).toBeChecked();
  expect(writes(fake.client)).toEqual([]);
});

test('a stored custom profile shows as custom, and a day all off says so', async () => {
  await show('en-US', {
    planning_prefs: JSON.stringify({ energy_profile: Array<EnergyLevel>(24).fill('off') }),
  });
  expect(screen.getByText('Custom')).toBeOnTheScreen();
  for (const name of ['Usual', 'Morning person', 'Night owl'])
    expect(preset(name)).not.toBeChecked();
  expect(screen.getByText('Every hour is off: no work is planned.')).toBeOnTheScreen();
});

test('a refused write says why and keeps the draft', async () => {
  const fake = await show('en-US');
  jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('offline queue full'));
  await fireEvent.press(preset('Night owl'));
  await fireEvent.press(screen.getByTestId('energy-save'));
  expect(await screen.findByText('Something unexpected went wrong.')).toBeOnTheScreen();
  expect(preset('Night owl')).toBeChecked();
  expect(screen.getByTestId('energy-save')).toBeOnTheScreen();
});
