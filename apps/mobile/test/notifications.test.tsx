// SPDX-License-Identifier: AGPL-3.0-only
// The notification inbox and its unread badges (E4 F4.3 Behavior 8, T4.3-09), on a phone: the list of what the device
// holds, reading and dismissing through offline commands, and the number on the app icon. The commands themselves are
// tested in packages/core on every Repo; the browser's tab title in notifications.web.test.ts.
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { setBadgeCountAsync } from 'expo-notifications';
import { router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { dismissNotification, NOTIFICATIONS_READ_MAX, readNotifications } from '@dawwen/core';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { ToastProvider } from '@dawwen/ui';
import { DirectionRoot } from '../src/direction';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';
import { NotificationInbox } from '../src/notifications/inbox';
import { INBOX_CLOCK_MS } from '../src/notifications/unread';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState, SyncProvider } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('expo-notifications', () => ({
  setBadgeCountAsync: jest.fn(() => Promise.resolve(true)),
}));

const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

/** What the server synced down: unread, read, dismissed and a capture confirmation, today and yesterday. */
const ROWS = () => [
  {
    id: 'n1',
    kind: 'reminder',
    status: 'sent',
    read_at: null,
    title: 'كلم المحاسب',
    body: 'مطعم زايد',
    deep_link: '/people',
    created_at: ago(0.5),
  },
  {
    id: 'n2',
    kind: 'reminder',
    status: 'read',
    read_at: ago(1),
    title: 'ابعت الفاتورة',
    body: null,
    deep_link: null,
    created_at: ago(2),
  },
  {
    id: 'n3',
    kind: 'capture_result',
    status: 'sent',
    read_at: null,
    title: 'اتسجلت',
    body: null,
    deep_link: null,
    created_at: ago(1),
  },
  {
    id: 'n4',
    kind: 'reminder',
    status: 'dismissed',
    read_at: ago(3),
    title: 'اتشال',
    body: null,
    deep_link: null,
    created_at: ago(3),
  },
  {
    id: 'n5',
    kind: 'missed',
    status: 'sent',
    read_at: null,
    title: 'فاتك: اجتماع المورد',
    body: null,
    deep_link: 'dawwen://nowhere',
    created_at: ago(30),
  },
];

let fake: ReturnType<typeof createFakeClient>;

function speak(language: 'ar-EG' | 'en-US') {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
}

async function openInbox(language: 'ar-EG' | 'en-US', state: Partial<FakeState> = {}) {
  speak(language);
  fake = createFakeClient({ sync: SYNCED, tables: { notifications: ROWS() }, ...state });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: '/inbox' });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const list = () => screen.getByTestId('notifications');
const shown = (): string[] =>
  within(list())
    .queryAllByTestId(/^notification-[a-z]\d+$/)
    .map((row) => (row.props as { testID: string }).testID.replace('notification-', ''));
const writes = () =>
  jest.mocked(fake.client.write).mock.calls.map(([command, args]) => [command.name, args]);

beforeEach(() => {
  // Noon in Cairo, so that "today" and "yesterday" do not depend on when the test runs. The timers still run.
  jest.useFakeTimers({ now: new Date('2026-12-29T10:00:00.000Z'), advanceTimers: true });
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest.mocked(setBadgeCountAsync).mockClear();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the list (F4.3 Behavior 8)', () => {
  test('in Arabic: newest first, by day, without dismissed rows, the unread ones marked', async () => {
    await openInbox('ar-EG');
    expect(within(list()).getByRole('heading', { name: 'التنبيهات' })).toBeOnTheScreen();
    expect(shown()).toEqual(['n1', 'n3', 'n2', 'n5']);
    expect(within(list()).getByText('امبارح')).toBeOnTheScreen();
    expect(within(list()).getByText('النهارده')).toBeOnTheScreen();
    // n1, n3 and n5 are not read; the confirmation n3 too, though it never counts towards the badge.
    expect(within(list()).queryAllByTestId(/^notification-unread-/)).toHaveLength(3);
    expect(within(list()).getAllByLabelText('مش مقروء')).toHaveLength(3);
    expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('تنبيهين جداد');
    expect(JSON.stringify(screen.toJSON())).toContain('"direction":"rtl"');
  });

  test('in English the same rows keep their own text', async () => {
    await openInbox('en-US');
    expect(within(list()).getByRole('heading', { name: 'Notifications' })).toBeOnTheScreen();
    expect(within(list()).getByText('كلم المحاسب')).toBeOnTheScreen();
    expect(within(list()).getByText('Yesterday')).toBeOnTheScreen();
    expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent(
      '2 new notifications',
    );
  });

  test('"mark all read" reads every unread row in one offline command', async () => {
    await openInbox('en-US');
    await fireEvent.press(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(writes()).toEqual([[readNotifications.name, { ids: ['n1', 'n3', 'n5'] }]]);
  });

  test('tapping a row reads it and opens its link', async () => {
    await openInbox('en-US');
    await fireEvent.press(within(screen.getByTestId('notification-n1')).getByText('كلم المحاسب'));
    expect(writes()).toEqual([[readNotifications.name, { ids: ['n1'] }]]);
    expect(screen).toHavePathname('/people');
  });

  test('a read row is not read again, and a link to a place this build lacks stays in the Inbox', async () => {
    await openInbox('en-US');
    await fireEvent.press(within(screen.getByTestId('notification-n2')).getByText('ابعت الفاتورة'));
    await fireEvent.press(
      within(screen.getByTestId('notification-n5')).getByText('فاتك: اجتماع المورد'),
    );
    expect(writes()).toEqual([[readNotifications.name, { ids: ['n5'] }]]);
    expect(screen).toHavePathname('/inbox');
  });

  test('the dismiss button dismisses that row offline', async () => {
    await openInbox('en-US');
    await fireEvent.press(screen.getByTestId('notification-dismiss-n2'));
    expect(writes()).toEqual([[dismissNotification.name, { id: 'n2' }]]);
  });

  test('a refused command says so, and the list stays', async () => {
    await openInbox('en-US');
    jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('E_NOT_FOUND'));
    await fireEvent.press(screen.getByTestId('notification-dismiss-n2'));
    expect(await screen.findByText('That did not go through. Try again.')).toBeOnTheScreen();
    expect(shown()).toContain('n2');
  });

  test('before the first sync it loads; with nothing at all the Inbox shows its own empty state', async () => {
    await openInbox('en-US', { sync: IDLE_SYNC_STATE, tables: { notifications: [] } });
    expect(screen.getByLabelText('Loading notifications…')).toBeOnTheScreen();
    await act(() => fake.set({ sync: SYNCED }));
    expect(screen.getByTestId('empty-inbox')).toBeOnTheScreen();
  });
});

describe('the empty state of the Notifications segment', () => {
  test.each([
    ['ar-EG', 'مفيش تنبيهات', 'التذكيرات والتنبيهات بتظهر هنا.'],
    ['en-US', 'No notifications', 'Reminders and alerts show up here.'],
  ] as const)('in %s it addresses nobody', async (language, title, message) => {
    speak(language);
    const { client } = createFakeClient({ sync: SYNCED, tables: { notifications: [] } });
    await render(
      <AppThemeProvider>
        <I18nProvider>
          <DirectionRoot>
            <SyncProvider client={client}>
              <ToastProvider closeLabel="x" route="/inbox">
                <NotificationInbox />
              </ToastProvider>
            </SyncProvider>
          </DirectionRoot>
        </I18nProvider>
      </AppThemeProvider>,
    );
    const empty = screen.getByTestId('notifications-empty');
    expect(within(empty).getByText(title)).toBeOnTheScreen();
    expect(within(empty).getByText(message)).toBeOnTheScreen();
    // No button to read all when there is nothing to read.
    expect(screen.queryByTestId('notifications-read-all')).toBeNull();
  });
});

describe('the app icon (F4.3 Behavior 8)', () => {
  const lastBadge = () => jest.mocked(setBadgeCountAsync).mock.calls.at(-1)?.[0];

  test('shows the unread count without capture confirmations, and follows what syncs', async () => {
    await openInbox('ar-EG');
    await waitFor(() => expect(lastBadge()).toBe(2));
    // Read on another device: the rows arrive read, and the badge goes.
    await act(() =>
      fake.set({
        tables: {
          notifications: ROWS().map((row) => ({ ...row, read_at: row.read_at ?? ago(0) })),
        },
      }),
    );
    await waitFor(() => expect(lastBadge()).toBe(0));
  });

  test('takes the count away when the owner signs out', async () => {
    await openInbox('en-US');
    await waitFor(() => expect(lastBadge()).toBe(2));
    // Sign-out lives in Settings → Account & devices (T0.9-01).
    await act(() => router.navigate('/settings/account'));
    await fireEvent.press(await screen.findByTestId('sign-out'));
    await waitFor(() => expect(fake.client.close).toHaveBeenCalled());
    await waitFor(() => expect(lastBadge()).toBe(0));
  });
});

describe('the window of 30 × 24 hours (02 §2.13), the same for the list and the badge', () => {
  const lastBadge = () => jest.mocked(setBadgeCountAsync).mock.calls.at(-1)?.[0];
  const unread = (id: string, created_at: string) => ({
    id,
    kind: 'reminder',
    status: 'sent',
    read_at: null,
    title: `old ${id}`,
    body: null,
    deep_link: null,
    created_at,
  });
  // 30 days back, to the hour: 03:00 in Cairo on the 30th calendar day back is 01:00 UTC.
  const edge = Date.parse('2026-11-29T10:00:00.000Z');

  test('a row past the window is neither listed nor counted, until the sweep removes it', async () => {
    await openInbox('en-US', {
      tables: {
        notifications: [
          unread('o1', new Date(edge - 60_000).toISOString()),
          unread('o2', '2026-11-29T01:00:00.000Z'),
        ],
      },
    });
    expect(screen.getByTestId('empty-inbox')).toBeOnTheScreen();
    await waitFor(() => expect(lastBadge()).toBe(0));
  });

  test('a row that leaves the window while the app is open leaves the list and the badge together', async () => {
    await openInbox('en-US', {
      tables: { notifications: [unread('o3', new Date(edge + INBOX_CLOCK_MS / 2).toISOString())] },
    });
    expect(shown()).toEqual(['o3']);
    await waitFor(() => expect(lastBadge()).toBe(1));
    await act(() => jest.advanceTimersByTimeAsync(INBOX_CLOCK_MS));
    await waitFor(() => expect(lastBadge()).toBe(0));
    expect(screen.getByTestId('empty-inbox')).toBeOnTheScreen();
  });
});

describe('"mark all read" with more than one command holds', () => {
  test('sends the ids in commands of at most NOTIFICATIONS_READ_MAX', async () => {
    const many = Array.from({ length: NOTIFICATIONS_READ_MAX + 1 }, (_, n) => ({
      ...ROWS()[0],
      id: `m${String(n).padStart(4, '0')}`,
    }));
    await openInbox('en-US', { tables: { notifications: many } });
    await fireEvent.press(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    const [first, second] = writes().map(([, args]) => (args as { ids: string[] }).ids);
    expect(first).toHaveLength(NOTIFICATIONS_READ_MAX);
    expect(second).toHaveLength(1);
    expect(new Set([...(first ?? []), ...(second ?? [])]).size).toBe(many.length);
  });
});
