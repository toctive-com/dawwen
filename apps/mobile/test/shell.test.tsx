// SPDX-License-Identifier: AGPL-3.0-only
// The frame of the app (E4 F4.7, T4.7-01): tabs, أنا, the sidebar, the header and the routes of the registry, in Arabic
// and English. The registry's own rules are tested in packages/core (shell/*.test.ts).
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions, StyleSheet } from 'react-native';
import { destinations, tabsOf } from '@dawwen/core';
import { IDLE_SYNC_STATE } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { DESTINATION_ICONS, TAB_SCREENS } from '../src/shell/destinations';
import { LINK_NOT_FOUND } from '../src/shell/links';
import type * as SecureStore from './secure-store';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const PERSON = '01900000-0000-7000-9000-000000000021';
const WORDS = {
  'ar-EG': {
    direction: 'rtl',
    tabs: ['النهارده', 'الوارد', 'الشغل', 'أنا'],
    today: 'النهارده',
    todayEmpty: 'مفيش حاجة النهارده لسه. اللي بيتسجّل بيظهر هنا.',
    inboxEmpty: 'الوارد فاضي. أي حاجة لازم تتراجع هتظهر هنا.',
    people: 'الناس',
    settings: 'الإعدادات',
    system: 'النظام',
    back: 'رجوع',
    search: 'بحث',
    portfolio: 'كل الشركات',
    notYet: 'الحتة دي لسه مش موجودة',
  },
  'en-US': {
    direction: 'ltr',
    tabs: ['Today', 'Inbox', 'Workspaces', 'Me'],
    today: 'Today',
    todayEmpty: 'Nothing for today yet. What you record shows up here.',
    inboxEmpty: 'Your Inbox is empty. Anything that needs you shows up here.',
    people: 'People',
    settings: 'Settings',
    system: 'System',
    back: 'Back',
    search: 'Search',
    portfolio: 'All businesses',
    notYet: 'That place is not here yet',
  },
} as const;
const LANGUAGES = Object.keys(WORDS) as Language[];

const before = Dimensions.get('window');
const resize = (width: number) =>
  act(() => {
    const window = { ...before, width };
    Dimensions.set({ window, screen: window });
  });

let fake: ReturnType<typeof createFakeClient>;

async function open(language: Language, initialUrl?: string, state: Partial<FakeState> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient(state);
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', initialUrl === undefined ? {} : { initialUrl });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const tabNames = () =>
  within(screen.getByTestId('tab-bar'))
    .getAllByRole('tab')
    .map((tab) => tab.props.accessibilityLabel as string);
const selectedTab = () =>
  within(screen.getByTestId('tab-bar'))
    .getAllByRole('tab')
    .filter(
      (tab) =>
        (tab.props as { accessibilityState?: { selected?: boolean } }).accessibilityState
          ?.selected === true,
    )
    .map((tab) => tab.props.accessibilityLabel as string);

interface Node {
  props: { style?: unknown };
  children: readonly (Node | string)[];
}
const hasMirror = (node: Node): boolean =>
  JSON.stringify(StyleSheet.flatten(node.props.style as never) ?? {}).includes('"scaleX":-1') ||
  node.children.some((child) => typeof child !== 'string' && hasMirror(child));

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});
afterEach(async () => {
  await resize(before.width);
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('[F4.7-AC2] a cold start without a link opens Today, in the language of the device', async () => {
    await open(language);
    expect(screen).toHavePathname('/today');
    expect(screen.getByRole('heading', { name: words.today })).toBeOnTheScreen();
    expect(JSON.stringify(screen.toJSON())).toContain(`"direction":"${words.direction}"`);
  });

  test('[F4.7-AC11] before M2 the tab bar has four tabs in reading order, and Today is chosen', async () => {
    await open(language);
    expect(tabNames()).toEqual(words.tabs);
    expect(selectedTab()).toEqual([words.today]);
  });

  test('[F4.7-AC14] Today and the Inbox show their registered empty states', async () => {
    await open(language);
    expect(within(screen.getByTestId('empty-today')).getByText(words.todayEmpty)).toBeOnTheScreen();
    // Empty once the first sync is complete: before it, the Inbox loads (F4.3 Behavior 8, T4.3-09).
    await open(language, '/inbox', {
      sync: { ...IDLE_SYNC_STATE, connected: true, hasSynced: true },
    });
    expect(within(screen.getByTestId('empty-inbox')).getByText(words.inboxEmpty)).toBeOnTheScreen();
  });

  test('[F4.7-AC7] every registered route opens from a cold start', async () => {
    for (const destination of destinations()) {
      // A part with fixed values, such as the section of Settings, takes the first; any other an id.
      const path = destination.route.replaceAll(
        /:([a-zA-Z]+)/g,
        (_, name: string) => destination.params?.[name]?.[0] ?? PERSON,
      );
      await open(language, path);
      expect(screen).toHavePathname(path);
      expect(screen.getByTestId(`screen-${destination.id}`)).toBeOnTheScreen();
    }
  });

  test('أنا starts with People, then the System group with Settings; Back returns to it', async () => {
    await open(language, '/me');
    const hub = screen.getByTestId('me-hub');
    const groups = within(hub).getAllByTestId(/^me-(people|plan|reflect|system)$/);
    expect(groups.map((group) => group.props.testID as string)).toEqual(['me-people', 'me-system']);
    expect(within(screen.getByTestId('me-system')).getByText(words.system)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('me-row-people'));
    expect(screen).toHavePathname('/people');
    expect(screen.getByRole('heading', { name: words.people })).toBeOnTheScreen();
    expect(selectedTab()).toEqual([words.tabs[3]]);

    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/me');
  });

  test('a link to a person or to Settings has أنا behind it', async () => {
    await open(language, `/people/${PERSON}`);
    expect(selectedTab()).toEqual([words.tabs[3]]);
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/me');

    await open(language, '/settings');
    expect(screen.getByRole('heading', { name: words.settings })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/me');
  });

  test.each(['/letters', LINK_NOT_FOUND])(
    'a link to a place this build does not have (%s) opens Today and says so',
    async (path) => {
      await open(language, path);
      await waitFor(() => expect(screen).toHavePathname('/today'));
      expect(await screen.findByText(words.notYet)).toBeOnTheScreen();
    },
  );

  test('the header has the scope, search and the sync indicator; search opens above the tabs', async () => {
    await open(language);
    const header = screen.getByTestId('shell-header');
    expect(within(header).getByRole('button', { name: words.portfolio })).toBeOnTheScreen();
    expect(within(header).getByTestId('sync-status')).toBeOnTheScreen();
    await fireEvent.press(within(header).getByRole('button', { name: words.search }));
    expect(screen).toHavePathname('/search');
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/today');
  });

  test('a wide window has the sidebar instead of the tab bar, in route-map order', async () => {
    await resize(1280);
    await open(language);
    expect(screen.queryByTestId('tab-bar')).toBeNull();
    const sidebar = screen.getByTestId('sidebar');
    const rows = within(sidebar).getAllByRole('link');
    expect(rows.map((row) => row.props.testID as string)).toEqual([
      'sidebar-search',
      'sidebar-today',
      'sidebar-inbox',
      'sidebar-workspaces',
      'sidebar-people',
      'sidebar-settings',
    ]);
    // Search is in the sidebar, so not again in the header.
    expect(screen.queryByTestId('header-search')).toBeNull();

    await fireEvent.press(within(sidebar).getByRole('link', { name: words.people }));
    expect(screen).toHavePathname('/people');
    expect(within(sidebar).getByRole('link', { name: words.people })).toHaveProp(
      'aria-current',
      'page',
    );
    await fireEvent.press(within(sidebar).getByTestId('sidebar-today'));
    expect(screen).toHavePathname('/today');
  });
});

test('on a wide window search keeps the sidebar, with its own row lit, and the header', async () => {
  await resize(1280);
  await open('en-US', '/search');
  const sidebar = screen.getByTestId('sidebar');
  expect(within(sidebar).getByTestId('sidebar-search')).toHaveProp('aria-current', 'page');
  expect(screen.getByTestId('shell-header')).toBeOnTheScreen();
  expect(screen.getByTestId('screen-search')).toBeOnTheScreen();
  expect(screen.queryByTestId('tab-bar')).toBeNull();

  await fireEvent.press(within(sidebar).getByTestId('sidebar-inbox'));
  expect(screen).toHavePathname('/inbox');
  await fireEvent.press(within(screen.getByTestId('sidebar')).getByTestId('sidebar-search'));
  expect(screen).toHavePathname('/search');
  const sidebars = screen.getAllByTestId('sidebar');
  expect(within(sidebars.at(-1)!).getByTestId('sidebar-search')).toHaveProp('aria-current', 'page');
});

test('on a phone search covers the tabs, without a sidebar', async () => {
  await open('en-US', '/search');
  expect(screen.getByTestId('screen-search')).toBeOnTheScreen();
  expect(screen.queryByTestId('sidebar')).toBeNull();
  expect(screen.queryByTestId('tab-bar')).toBeNull();
});

test('the back chevron points to where reading came from: right in Arabic, left in English', async () => {
  for (const [language, flipped] of [
    ['ar-EG', true],
    ['en-US', false],
  ] as const) {
    await open(language, '/people');
    expect(hasMirror(screen.getByTestId('back'))).toBe(flipped);
  }
});

test('Back from the root of a tab goes to Today, and a tab keeps its place while another is shown', async () => {
  await open('en-US');
  await fireEvent.press(screen.getByRole('tab', { name: 'Me' }));
  await fireEvent.press(screen.getByTestId('me-row-people'));
  expect(screen).toHavePathname('/people');

  await fireEvent.press(screen.getByRole('tab', { name: 'Inbox' }));
  expect(screen).toHavePathname('/inbox');
  await fireEvent.press(screen.getByRole('tab', { name: 'Me' }));
  expect(screen).toHavePathname('/people');
  // The chosen tab again: back to its root.
  await fireEvent.press(screen.getByRole('tab', { name: 'Me' }));
  expect(screen).toHavePathname('/me');

  await fireEvent.press(screen.getByRole('tab', { name: 'Inbox' }));
  await act(() => {
    router.back();
  });
  expect(screen).toHavePathname('/today');
});

test('the scope chip names the workspace the views show', async () => {
  await open('ar-EG', '/today', {
    tables: {
      local_kv: [{ id: 'active_scope', value: JSON.stringify({ kind: 'workspace', id: 'w1' }) }],
      workspaces: [
        { id: 'w1', name: 'مطعم زايد', kind: 'business', color: 'orange', icon: 'utensils' },
      ],
    },
  });
  expect(within(screen.getByTestId('shell-header')).getByText('مطعم زايد')).toBeOnTheScreen();
});

test('every tab has a screen, and every row a person sees has an icon', () => {
  for (const tab of tabsOf(destinations())) expect(TAB_SCREENS[tab.id]).toBeDefined();
  for (const d of destinations()) {
    if (d.phoneEntry.kind === 'inside') continue;
    expect([d.id, DESTINATION_ICONS[d.id]]).toEqual([d.id, expect.any(String)]);
  }
});

test('while the stored session is read, the screens of the account wait behind the cover', async () => {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: 'en-US' }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient();
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  // A slow keychain, as Credential Manager on Windows: the session stays unknown until it answers.
  let answer = () => {};
  const read = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const { getItemAsync } = jest.requireMock<typeof SecureStore>('expo-secure-store');
  const original = getItemAsync.getMockImplementation();
  getItemAsync.mockImplementation(async (key) => {
    await read;
    return original?.(key) ?? null;
  });
  try {
    await renderRouter('./app');
    expect(screen.queryAllByRole('heading')).toEqual([]);
    // Neither the header nor its workspaces query is mounted.
    expect(screen.queryByTestId('shell-header')).toBeNull();
    expect(screen.queryByTestId('scope')).toBeNull();

    await act(() => answer());
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeOnTheScreen();
    expect(screen.getByTestId('shell-header')).toBeOnTheScreen();
  } finally {
    if (original) getItemAsync.mockImplementation(original);
  }
});
