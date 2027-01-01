// SPDX-License-Identifier: AGPL-3.0-only
// The calendar view of a workspace (E4 F4.5 Behavior 4, T4.5-09) on the routes of the app, in Arabic and English: the
// week from the start side with the owner's week start and days off, the Hijri day, entries with their labels, moves
// by the menu and by screen-reader actions with their undo, the views and the pages, and summer time in Cairo.
import { createFormat, type Day, type Locale } from '@dawwen/i18n';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { type HostInstance, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { CalendarScreen } from '../src/calendar/calendar-screen';
import { CALENDAR_HOURS, CalendarView } from '../src/calendar/calendar-view';
import * as model from '../src/calendar/model';
import type { CalendarEntry } from '../src/calendar/model';
import { I18nProvider } from '../src/i18n';
import { startSync } from '../src/sync/start';
import { AppThemeProvider } from '../src/theme';
import type { Hours } from '../src/time-grid';
import { items as stored, SIGNED_IN } from './secure-store';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const LANGUAGES: Language[] = ['ar-EG', 'en-US'];
const localeOf = (language: Language): Locale => (language === 'ar-EG' ? 'ar' : 'en');
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };
const CAIRO = 'Africa/Cairo';

const KITCHEN = '01900000-0000-7000-8000-0000000000b1';

const WORKSPACES = [
  {
    id: KITCHEN,
    name: 'مطبخ تجريبي',
    name_alt: null,
    kind: 'business',
    color: 'orange',
    icon: 'utensils',
    vocabulary: [],
    sort_key: 'a1',
    archived_at: null,
  },
];

/** Friday and Saturday off (an owner's override of the D-097 default), week from Saturday. */
const FRI_SAT_OFF = { work_days: [0, 1, 2, 3, 4], week_start: 6, day_rollover: 'midnight' };

const settings = (time_prefs: object) => ({
  timezone: CAIRO,
  numerals: 'latn',
  time_prefs: JSON.stringify(time_prefs),
  location_lat: null,
  location_lng: null,
});

const item = (id: string, title: string, fields: Record<string, unknown> = {}) => ({
  id,
  workspace_id: KITCHEN,
  type: 'task',
  title,
  status: 'todo',
  due_at: null,
  due_date: null,
  due_precision: null,
  start_at: null,
  end_at: null,
  all_day: 0,
  rrule: null,
  scheduled_for: null,
  deleted_at: null,
  ...fields,
});

const winter = (wall: string) => new Date(`${wall}:00+02:00`).toISOString();
const summer = (wall: string) => new Date(`${wall}:00+03:00`).toISOString();

const MEETING = item('i-meeting', 'مقابلة المورد', {
  type: 'event',
  status: null,
  start_at: winter('2027-01-03T10:00'),
  end_at: winter('2027-01-03T11:30'),
});
const REVIEW = item('i-review', 'Review with Hassan', {
  type: 'event',
  status: null,
  start_at: winter('2027-01-03T11:00'),
  end_at: winter('2027-01-03T12:00'),
});
const STOCK = item('i-stock', 'جرد المخزن', { scheduled_for: '2027-01-07' });
const INVOICE = item('i-invoice', 'Supplier invoice', {
  due_precision: 'exact',
  due_at: winter('2027-01-06T15:00'),
});
const REPORT = item('i-report', 'التقرير الأسبوعي', {
  due_precision: 'week',
  due_date: '2027-01-07',
});
const BUSY_DAY = ['a', 'b', 'c', 'd', 'e'].map((letter) =>
  item(`i-busy-${letter}`, `Busy ${letter}`, { scheduled_for: '2027-01-12' }),
);
const EARLY = item('i-early', 'سحور مع العيلة', {
  type: 'event',
  status: null,
  start_at: summer('2027-04-30T01:30'),
  end_at: summer('2027-04-30T02:30'),
});
const ITEMS = [MEETING, REVIEW, STOCK, INVOICE, REPORT, ...BUSY_DAY, EARLY];

let fake: ReturnType<typeof createFakeClient>;

async function open(
  language: Language,
  query = 'calendar=week&day=2027-01-06',
  timePrefs: object = FRI_SAT_OFF,
) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient({
    sync: SYNCED,
    tables: { workspaces: WORKSPACES, user_settings: [settings(timePrefs)], items: ITEMS },
  });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: `/w/${KITCHEN}?view=calendar&${query}` });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
  await screen.findByTestId('calendar');
}

const columns = () =>
  screen
    .getAllByTestId(/^day-\d{4}-\d{2}-\d{2}$/)
    .map((column) => (column.props as { testID: string }).testID.slice(4));
const direction = () => /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1];
const styleOf = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style as StyleProp<ViewStyle>) as ViewStyle;
/** What a screen reader says for a part: `aria-label` becomes `accessibilityLabel` on a pressable. */
const labelOf = (testID: string) => {
  const props = screen.getByTestId(testID).props as {
    'aria-label'?: string;
    accessibilityLabel?: string;
  };
  return props['aria-label'] ?? props.accessibilityLabel ?? '';
};
const writes = () =>
  jest
    .mocked(fake.client.write)
    .mock.calls.map(([command, args]) => [command.name, args] as [string, unknown]);

/** Jest has no layout: a menu asks where its block is. */
function measureMenus() {
  const native = View.prototype as Pick<HostInstance, 'measureInWindow'>;
  return jest.spyOn(native, 'measureInWindow').mockImplementation((answer) => {
    answer(300, 100, 48, 48);
  });
}

const WORDS = {
  'ar-EG': {
    off: 'أجازة',
    event: 'موعد',
    task: 'مهمة',
    deadline: 'ميعاد تسليم',
    allDay: 'طول اليوم',
    weekEnd: 'آخر الأسبوع',
    range: (from: string, to: string) => `من ${from} لـ${to}`,
    label: (parts: string[]) => parts.join('، '),
    month: 'شهر',
    day: 'يوم',
    next: 'التالي',
    previous: 'السابق',
    today: 'النهارده',
    undo: 'تراجع',
    moveLater: 'انقله يوم لقدام',
    calendar: 'التقويم',
    projects: 'المشاريع',
    more: (count: number) => (count === 3 ? '3 حاجات كمان، افتح اليوم' : `${count}`),
    moreHere: (count: number) => (count === 3 ? '3 حاجات كمان، اعرضها كلها' : `${count}`),
    fewer: 'اعرض أقل',
  },
  'en-US': {
    off: 'day off',
    event: 'event',
    task: 'task',
    deadline: 'deadline',
    allDay: 'All day',
    weekEnd: 'End of the week',
    range: (from: string, to: string) => `${from} to ${to}`,
    label: (parts: string[]) => parts.join(', '),
    month: 'Month',
    day: 'Day',
    next: 'Next',
    previous: 'Previous',
    today: 'Today',
    undo: 'Undo',
    moveLater: 'One day later',
    calendar: 'Calendar',
    projects: 'Projects',
    more: (count: number) => `${count} more, open the day`,
    moreHere: (count: number) => `${count} more, show them all`,
    fewer: 'Show fewer',
  },
} as const;

beforeEach(() => {
  stored.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];
  const format = createFormat({ locale: localeOf(language), timeZone: CAIRO });

  test('[F4.5-AC3] the week starts on Saturday at the start side, and Friday and Saturday are shaded and said', async () => {
    await open(language);
    expect(columns()).toEqual([
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
    ]);
    // The row starts at the start side: Saturday is the rightmost column in Arabic.
    expect(direction()).toBe(language === 'ar-EG' ? 'rtl' : 'ltr');
    expect(screen.getByTestId('off-day-2027-01-02')).toBeOnTheScreen();
    expect(screen.getByTestId('off-day-2027-01-08')).toBeOnTheScreen();
    expect(screen.queryByTestId('off-day-2027-01-03')).toBeNull();
    expect(screen.getByTestId('off-head-2027-01-08')).toBeOnTheScreen();
    expect(screen.getByTestId('off-all-day-2027-01-08')).toBeOnTheScreen();
    expect(labelOf('head-2027-01-08')).toContain(words.off);
    expect(labelOf('head-2027-01-05')).not.toContain(words.off);
    // A head's name starts with what it shows (WCAG 2.5.3), then says the whole day.
    for (const day of columns() as Day[]) {
      const shown = [
        format.weekday(day, { isShort: true }),
        format.dayOfMonth(day),
        format.hijriDayOfMonth(day),
      ].join(' ');
      expect(labelOf(`head-${day}`).startsWith(shown)).toBe(true);
    }
  });

  test.each([
    [0, '2027-01-03', '2027-01-09'],
    [1, '2027-01-04', '2027-01-10'],
  ])('with week start %i the week runs from %s to %s', async (weekStart, first, last) => {
    await open(language, 'calendar=week&day=2027-01-06', { ...FRI_SAT_OFF, week_start: weekStart });
    expect(columns()[0]).toBe(first);
    expect(columns().at(-1)).toBe(last);
  });

  test('the Hijri day stands under each Gregorian day', async () => {
    await open(language);
    const hijri = format.hijriDayOfMonth('2027-01-02');
    expect(hijri).toBeDefined();
    expect(screen.getByTestId('hijri-2027-01-02')).toHaveTextContent(hijri ?? '');
  });

  test('events, tasks and dues each have a label that says what and when', async () => {
    await open(language);
    const time = (iso: string) => format.time(new Date(iso));
    expect(
      screen.getByRole('button', {
        name: words.label([
          'مقابلة المورد',
          words.event,
          words.range(time(winter('2027-01-03T10:00')), time(winter('2027-01-03T11:30'))),
        ]),
      }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', {
        name: words.label(['جرد المخزن', words.task, words.allDay]),
      }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', {
        name: words.label(['Supplier invoice', words.deadline, time(winter('2027-01-06T15:00'))]),
      }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', {
        name: words.label(['التقرير الأسبوعي', words.deadline, words.weekEnd]),
      }),
    ).toBeOnTheScreen();
    // The two events of Sunday overlap: side by side, half the column each.
    expect(styleOf('entry-event:i-meeting')).toMatchObject({ start: '0%', width: '50%' });
    expect(styleOf('entry-event:i-review')).toMatchObject({ start: '50%', width: '50%' });
    expect(
      within(screen.getByTestId('all-day-2027-01-07')).getByTestId('entry-task:i-stock'),
    ).toBeOnTheScreen();
  });

  test('[F4.5-AC4] [F4.5-AC5] "Move to" Sunday sets scheduled_for to that Sunday, and one undo gives Thursday back', async () => {
    await open(language);
    const measure = measureMenus();
    try {
      await fireEvent(screen.getByTestId('entry-press-task:i-stock'), 'longPress');
      const menu = await screen.findByTestId('calendar-menu');
      await fireEvent.press(
        within(menu).getByRole('menuitem', { name: format.date('2027-01-03') }),
      );
    } finally {
      measure.mockRestore();
    }
    await waitFor(() =>
      expect(writes()).toEqual([
        ['items.setDates', { id: 'i-stock', patch: { scheduled_for: '2027-01-03' } }],
      ]),
    );
    await fireEvent.press(await screen.findByRole('button', { name: words.undo }));
    await waitFor(() =>
      expect(writes()[1]).toEqual([
        'items.setDates',
        { id: 'i-stock', patch: { scheduled_for: '2027-01-07' } },
      ]),
    );
  });

  test('[F4.5-AC5] a screen reader moves an event a day later without dragging', async () => {
    await open(language);
    await fireEvent(screen.getByTestId('entry-press-event:i-meeting'), 'accessibilityAction', {
      nativeEvent: { actionName: 'later_day' },
    });
    await waitFor(() =>
      expect(writes()).toEqual([
        [
          'items.setDates',
          {
            id: 'i-meeting',
            patch: {
              start_at: winter('2027-01-04T10:00'),
              end_at: winter('2027-01-04T11:30'),
            },
          },
        ],
      ]),
    );
    // A due is not moved from the calendar: its actions have no moves.
    const actions = (
      screen.getByTestId('entry-press-due:i-invoice').props as {
        accessibilityActions: { name: string }[];
      }
    ).accessibilityActions.map(({ name }) => name);
    expect(actions).toEqual(['activate', 'longpress']);
  });

  test('the views switch, the pages turn, and a full month day shows "+N"', async () => {
    await open(language);
    await fireEvent.press(screen.getByRole('radio', { name: words.month }));
    expect(await screen.findByTestId('calendar-month')).toBeOnTheScreen();
    expect(screen.getByTestId('off-cell-2027-01-08')).toBeOnTheScreen();
    expect(
      labelOf('cell-head-2027-01-08').startsWith(
        `${format.dayOfMonth('2027-01-08')} ${format.hijriDayOfMonth('2027-01-08') ?? ''}`,
      ),
    ).toBe(true);
    expect(screen).toHaveSearchParams({
      workspaceId: KITCHEN,
      view: 'calendar',
      calendar: 'month',
      day: '2027-01-06',
    });
    // Five tasks on 12 January: two show, and "+3" opens the day.
    expect(labelOf('more-2027-01-12')).toBe(words.more(3));
    await fireEvent.press(screen.getByTestId('more-2027-01-12'));
    expect(screen).toHaveSearchParams({
      workspaceId: KITCHEN,
      view: 'calendar',
      calendar: 'day',
      day: '2027-01-12',
    });
    expect(columns()).toEqual(['2027-01-12']);
    // The day view lists every entry of its all-day lane.
    expect(
      within(screen.getByTestId('all-day-2027-01-12')).getAllByTestId(/^entry-task:/),
    ).toHaveLength(5);
    expect(screen.queryByTestId('more-2027-01-12')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: words.next }));
    expect(columns()).toEqual(['2027-01-13']);
    await fireEvent.press(
      screen.getByRole('radio', { name: language === 'ar-EG' ? '3 أيام' : '3 days' }),
    );
    expect(columns()).toEqual(['2027-01-13', '2027-01-14', '2027-01-15']);
    await fireEvent.press(screen.getByRole('button', { name: words.previous }));
    expect(columns()).toEqual(['2027-01-10', '2027-01-11', '2027-01-12']);
    // Today brings back the days around now, with the line of now in today's column.
    await fireEvent.press(screen.getByRole('button', { name: words.today }));
    expect(screen.getByTestId('now-line')).toBeOnTheScreen();
  });

  test('in a week, "+N" opens the all-day lane where it is, so every entry of a full day can be reached', async () => {
    await open(language, 'calendar=week&day=2027-01-12');
    const lane = () =>
      within(screen.getByTestId('all-day-2027-01-12')).getAllByTestId(/^entry-task:/);
    expect(lane()).toHaveLength(2);
    expect(labelOf('more-2027-01-12')).toBe(words.moreHere(3));
    await fireEvent.press(screen.getByTestId('more-2027-01-12'));
    // Still the week, and all five tasks of the day with their moves.
    expect(columns()).toHaveLength(7);
    expect(screen).toHaveSearchParams({
      workspaceId: KITCHEN,
      view: 'calendar',
      calendar: 'week',
      day: '2027-01-12',
    });
    expect(lane()).toHaveLength(5);
    expect(screen.getByTestId('entry-press-task:i-busy-e')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: words.fewer }));
    expect(lane()).toHaveLength(2);
    // A new page of days starts with the lane closed.
    await fireEvent.press(screen.getByTestId('more-2027-01-12'));
    await fireEvent.press(screen.getByRole('button', { name: words.next }));
    await fireEvent.press(screen.getByRole('button', { name: words.previous }));
    expect(lane()).toHaveLength(2);
  });

  test('on the night the clocks go forward in Cairo, an event at 1:30 stands at 1:30', async () => {
    await open(language, 'calendar=day&day=2027-04-30');
    // One hour is 48 points.
    expect(styleOf('entry-event:i-early')).toMatchObject({ top: 72, height: 48 });
  });

  test('the workspace page opens its calendar, and the calendar goes back to the projects', async () => {
    await open(language);
    await fireEvent.press(screen.getByRole('button', { name: words.projects }));
    expect(await screen.findByTestId('project-list')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: words.calendar }));
    expect(await screen.findByTestId('calendar')).toBeOnTheScreen();
  });
});

test('a day that is not a day falls back to today, and an unknown view to the week', async () => {
  await open('en-US', 'calendar=year&day=2027-02-30');
  expect(columns()).toHaveLength(7);
  expect(screen.getByTestId('now-line')).toBeOnTheScreen();
});

test('[F4.5-AC3] every day of the week is a workday under the D-097 default: nothing is shaded', async () => {
  await open('ar-EG', 'calendar=week&day=2027-01-06', { week_start: 6 });
  expect(screen.queryAllByTestId(/^off-/)).toEqual([]);
});

test('a tap on an entry opens its item', async () => {
  await open('en-US');
  await fireEvent.press(screen.getByTestId('entry-press-event:i-meeting'));
  await waitFor(() => expect(screen).toHavePathname('/i/i-meeting'));
});

test('other sources join as lists of entries, and each day column has a place for its markers', async () => {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: 'en-US' }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient({
    sync: SYNCED,
    tables: { user_settings: [settings(FRI_SAT_OFF)], items: [] },
  });
  // An imported event of F4.6 and the prayer markers of F5.6 are not built yet; their shapes are these.
  const imported: CalendarEntry = {
    key: 'external:abc',
    kind: 'external',
    title: 'Dentist',
    start: new Date(winter('2027-01-04T17:00')),
    end: new Date(winter('2027-01-04T18:00')),
    movable: 'none',
  };
  const overlay = jest.fn((day: string, hours: Hours) => (
    <View testID={`marker-${day}`} style={{ top: 12 * hours.height }} />
  ));
  await render(
    <SyncProvider client={fake.client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction="ltr">
            <ToastProvider closeLabel="x" route="/w">
              <CalendarScreen
                workspaceId={KITCHEN}
                view="week"
                anchor="2027-01-06"
                onChangeView={jest.fn()}
                onChangeAnchor={jest.fn()}
                extraSources={[[imported]]}
                renderDayOverlay={overlay}
              />
            </ToastProvider>
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>,
  );
  expect(
    within(screen.getByTestId('day-2027-01-04')).getByTestId('entry-external:abc'),
  ).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: /^Dentist, calendar event, / })).toBeOnTheScreen();
  expect(overlay).toHaveBeenCalledWith('2027-01-02', CALENDAR_HOURS);
  expect(screen.getByTestId('marker-2027-01-08')).toBeOnTheScreen();
  // Another calendar's event is not moved here: a screen-reader move says so and writes nothing.
  await fireEvent(screen.getByTestId('entry-press-external:abc'), 'accessibilityAction', {
    nativeEvent: { actionName: 'later_day' },
  });
  expect(fake.client.write).not.toHaveBeenCalled();
});

test('after midnight and before Fajr, "today" is still yesterday but the line of now is on the new day', async () => {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: 'en-US' }] as unknown as ReturnType<typeof getLocales>);
  await render(
    <I18nProvider>
      <AppThemeProvider>
        <DirectionProvider direction="ltr">
          <ToastProvider closeLabel="x" route="/w">
            <CalendarView
              view="three_days"
              anchor="2027-01-01"
              today="2027-01-01"
              now={new Date(winter('2027-01-02T02:30'))}
              zone={CAIRO}
              weekStart={6}
              workDays={[0, 1, 2, 3, 4]}
              entries={[]}
              format={createFormat({ locale: 'en', timeZone: CAIRO })}
              onChangeView={jest.fn()}
              onChangeAnchor={jest.fn()}
              onOpen={jest.fn()}
              onMove={jest.fn()}
            />
          </ToastProvider>
        </DirectionProvider>
      </AppThemeProvider>
    </I18nProvider>,
  );
  const line = within(screen.getByTestId('day-2027-01-02')).getByTestId('now-line');
  expect((StyleSheet.flatten(line.props.style as StyleProp<ViewStyle>) as ViewStyle).top).toBe(
    2.5 * CALENDAR_HOURS.height,
  );
  expect(within(screen.getByTestId('day-2027-01-01')).queryByTestId('now-line')).toBeNull();
});

test('a tick of the clock moves the line of now without working the entries out again', async () => {
  jest.useFakeTimers({ now: new Date(winter('2027-01-06T10:00')) });
  const worked = jest.spyOn(model, 'entriesOfItems');
  try {
    jest
      .mocked(getLocales)
      .mockReturnValue([{ languageTag: 'en-US' }] as unknown as ReturnType<typeof getLocales>);
    fake = createFakeClient({
      sync: SYNCED,
      tables: { user_settings: [settings(FRI_SAT_OFF)], items: [MEETING] },
    });
    await render(
      <SyncProvider client={fake.client}>
        <I18nProvider>
          <AppThemeProvider>
            <DirectionProvider direction="ltr">
              <ToastProvider closeLabel="x" route="/w">
                <CalendarScreen
                  workspaceId={KITCHEN}
                  view="week"
                  onChangeView={jest.fn()}
                  onChangeAnchor={jest.fn()}
                />
              </ToastProvider>
            </DirectionProvider>
          </AppThemeProvider>
        </I18nProvider>
      </SyncProvider>,
    );
    const top = () => styleOf('now-line').top;
    expect(top()).toBe(10 * CALENDAR_HOURS.height);
    const before = worked.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    await act(() => {
      jest.advanceTimersByTime(60 * 60_000);
    });
    expect(top()).toBe(11 * CALENDAR_HOURS.height);
    expect(worked.mock.calls.length).toBe(before);
  } finally {
    worked.mockRestore();
    jest.useRealTimers();
  }
});
