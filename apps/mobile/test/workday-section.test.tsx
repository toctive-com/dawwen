// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Workday & energy with the shared work-week control (F2.4, T2.4-10; D-097), in Arabic and English: the
// user's days and hours written with `settings.update {group:'time_prefs'}`, and a workspace's own week written with
// `workspace.update`, cleared back to NULL when it follows the user again.
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { WorkdaySection } from '../src/settings/content/workday';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, type FakeClient, SyncProvider } from './sync-client';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
type Row = Record<string, unknown>;

const SETTINGS: Row = { timezone: 'Africa/Cairo', numerals: 'latn', time_prefs: null };
const RESTAURANT = {
  id: '019b6a00-0000-7000-8000-0000000000aa',
  name: 'Koshary Corner',
  work_days: null,
  work_hours: null,
};

async function show(
  language: Language,
  {
    settings = {},
    workspaces = [RESTAURANT],
    hasRow = true,
  }: { settings?: Row; workspaces?: Row[]; hasRow?: boolean } = {},
) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({
    tables: { user_settings: hasRow ? [{ ...SETTINGS, ...settings }] : [], workspaces },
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

const valueOf = (testID: string) => screen.getByTestId(`${testID}-value`);

afterEach(() => {
  jest.clearAllMocks();
});

describe('the user work week', () => {
  it('[T2.4-10] shows every day a workday, 09:00–21:00, from Saturday, in Arabic (D-036, D-097)', async () => {
    await show('ar-EG');
    const mine = screen.getByTestId('workday-mine');
    expect(within(mine).getByRole('heading', { name: 'أسبوع العمل' })).toBeOnTheScreen();
    expect(within(mine).getByText('أيام العمل')).toBeOnTheScreen();
    expect(within(mine).getByText('ساعات العمل')).toBeOnTheScreen();
    const chips = within(mine).getAllByTestId(/^work-week-day-\d$/);
    expect(chips.map((chip) => chip.props.testID as string)).toEqual(
      [6, 0, 1, 2, 3, 4, 5].map((day) => `work-week-day-${String(day)}`),
    );
    expect(within(mine).getByTestId('work-week-day-6')).toHaveTextContent('السبت');
    for (const day of [0, 1, 2, 3, 4, 5, 6]) {
      expect(valueOf(`work-week-hours-${String(day)}`)).toHaveTextContent('9:00 ص – 9:00 م');
    }
    expect(screen.queryByTestId('work-week-save')).toBeNull();
  });

  it('[T2.4-10] a day off and a later end on Thursday are one settings.update of time_prefs', async () => {
    const fake = await show('en-US');
    await fireEvent.press(screen.getByTestId('work-week-day-5'));
    expect(valueOf('work-week-hours-5')).toHaveTextContent('Day off');
    await fireEvent.press(screen.getByTestId('work-week-change-4'));
    const endPicker = screen.getByTestId('work-week-end-4');
    // 21:00 → 09:00 → 02:00 the next day: AM, then five hours up around the face of the clock.
    await fireEvent.press(within(endPicker).getByRole('radio', { name: 'AM' }));
    const [end] = within(endPicker).getAllByRole('spinbutton');
    for (let step = 0; step < 5; step += 1) {
      await act(() =>
        fireEvent(end!, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } }),
      );
    }
    expect(valueOf('work-week-hours-4')).toHaveTextContent('9:00 AM – 2:00 AM (next day)');
    expect(screen.getByText('Different hours')).toBeOnTheScreen();
    expect(writes(fake.client)).toEqual([]);

    await fireEvent.press(screen.getByTestId('work-week-save'));
    expect(writes(fake.client)).toEqual([
      [
        'settings.update',
        {
          group: 'time_prefs',
          patch: {
            work_days: [0, 1, 2, 3, 4, 6],
            work_hours: [
              { days: [0, 1, 2, 3, 6], start: '09:00', end: '21:00' },
              { days: [4], start: '09:00', end: '02:00' },
            ],
          },
        },
      ],
    ]);
    expect(await screen.findByText('Work week saved')).toBeOnTheScreen();
  });

  it('keeps one workday: the last one cannot be turned off', async () => {
    const fake = await show('en-US', {
      settings: { time_prefs: JSON.stringify({ work_days: [3] }) },
    });
    await fireEvent.press(screen.getByTestId('work-week-day-3'));
    expect(await screen.findByText('At least one day stays a workday.')).toBeOnTheScreen();
    expect(valueOf('work-week-hours-3')).toHaveTextContent('9:00 AM – 9:00 PM');
    expect(screen.queryByTestId('work-week-save')).toBeNull();
    expect(writes(fake.client)).toEqual([]);
  });

  it('the same hours for every workday, and discarding a draft', async () => {
    const fake = await show('en-US', {
      settings: {
        time_prefs: JSON.stringify({
          work_hours: [
            { days: [0, 1, 2, 3, 4, 5], start: '09:00', end: '21:00' },
            { days: [6], start: '12:00', end: '16:00' },
          ],
        }),
      },
    });
    expect(valueOf('work-week-hours-6')).toHaveTextContent('12:00 PM – 4:00 PM');
    await fireEvent.press(screen.getByTestId('work-week-change-6'));
    await fireEvent.press(screen.getByTestId('work-week-apply-all'));
    expect(valueOf('work-week-hours-1')).toHaveTextContent('12:00 PM – 4:00 PM');
    await fireEvent.press(screen.getByTestId('work-week-discard'));
    expect(valueOf('work-week-hours-1')).toHaveTextContent('9:00 AM – 9:00 PM');
    expect(writes(fake.client)).toEqual([]);
  });

  it('a start equal to the end cannot be saved', async () => {
    await show('en-US', {
      settings: {
        time_prefs: JSON.stringify({
          work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '10:00' }],
        }),
      },
    });
    await fireEvent.press(screen.getByTestId('work-week-change-0'));
    const [end] = within(screen.getByTestId('work-week-end-0')).getAllByRole('spinbutton');
    await act(() =>
      fireEvent(end!, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } }),
    );
    expect(screen.getByText('The start and the end must differ.')).toBeOnTheScreen();
    expect(screen.getByTestId('work-week-save')).toBeDisabled();
  });

  it('waits for the synced settings row', async () => {
    await show('en-US', { hasRow: false });
    expect(screen.getByTestId('workday-waiting')).toBeOnTheScreen();
    expect(screen.queryByTestId('work-week')).toBeNull();
    expect(screen.queryByTestId('workday-workspaces')).toBeNull();
  });
});

describe('a workspace with its own week', () => {
  const choice = (name: string) => screen.getByRole('radio', { name });

  it('[T2.4-10] follows the user until it gets its own days and hours through workspace.update', async () => {
    const fake = await show('en-US');
    const part = screen.getByTestId('workday-workspaces');
    expect(within(part).getByRole('heading', { name: 'Workspace hours' })).toBeOnTheScreen();
    expect(within(part).getByText('Koshary Corner')).toBeOnTheScreen();
    expect(choice('My hours')).toBeChecked();
    const week = `workday-workspace-${RESTAURANT.id}-week`;
    expect(screen.queryByTestId(week)).toBeNull();

    await fireEvent.press(choice('Its own hours'));
    // Nothing written yet: a copy of the user's week to change.
    expect(writes(fake.client)).toEqual([]);
    for (const day of [0, 1, 2])
      await fireEvent.press(screen.getByTestId(`${week}-day-${String(day)}`));
    await fireEvent.press(screen.getByTestId(`${week}-save`));
    expect(writes(fake.client)).toEqual([
      [
        'workspace.update',
        {
          id: RESTAURANT.id,
          patch: {
            work_days: [3, 4, 5, 6],
            work_hours: [{ days: [3, 4, 5, 6], start: '09:00', end: '21:00' }],
          },
        },
      ],
    ]);
  });

  it('[T2.4-10] shows its stored week, and going back to the user week writes NULL', async () => {
    const fake = await show('ar-EG', {
      workspaces: [
        {
          ...RESTAURANT,
          work_days: JSON.stringify([4, 5, 6]),
          work_hours: JSON.stringify([{ days: [4, 5, 6], start: '12:00', end: '01:00' }]),
        },
      ],
    });
    const week = `workday-workspace-${RESTAURANT.id}-week`;
    expect(choice('مواعيد خاصة')).toBeChecked();
    expect(valueOf(`${week}-hours-5`)).toHaveTextContent('12:00 م – 1:00 ص (اليوم التالي)');
    expect(valueOf(`${week}-hours-0`)).toHaveTextContent('إجازة');

    await fireEvent.press(choice('مواعيدي'));
    expect(writes(fake.client)).toEqual([
      ['workspace.update', { id: RESTAURANT.id, patch: { work_days: null, work_hours: null } }],
    ]);
    expect(await screen.findByText('«Koshary Corner» رجعت على مواعيدك العادية.')).toBeOnTheScreen();
    expect(screen.queryByTestId(week)).toBeNull();
    await act(() => {
      fake.set({ tables: { workspaces: [RESTAURANT] } });
    });
    expect(choice('مواعيدي')).toBeChecked();
  });

  it('says so when there is no business', async () => {
    await show('en-US', { workspaces: [] });
    expect(screen.getByTestId('workday-workspaces-none')).toHaveTextContent('No businesses yet.');
  });

  it('a refused write says why and keeps the choice as stored', async () => {
    const fake = await show('en-US', {
      workspaces: [{ ...RESTAURANT, work_days: JSON.stringify([1]) }],
    });
    jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('offline queue full'));
    await fireEvent.press(choice('My hours'));
    expect(await screen.findByText('Something unexpected went wrong.')).toBeOnTheScreen();
    expect(choice('Its own hours')).toBeChecked();
  });
});
