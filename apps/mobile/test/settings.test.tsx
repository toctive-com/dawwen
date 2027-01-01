// SPDX-License-Identifier: AGPL-3.0-only
// The shell of Settings (F0.9, T0.9-01): the sections of the IA, the stacked layout of a phone and the two panes of a
// wide window, settings search, and the links `dawwen://settings/<section>`, in Arabic and English. The table of sections
// and the search rules are tested in packages/core (settings/sections.test.ts).
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { SETTINGS_SECTION_IDS, SETTINGS_SECTIONS } from '@dawwen/core';
import { createI18n, LOCALES } from '@dawwen/i18n';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';
import { startSync } from '../src/sync/start';
import { keyOf } from '../src/shell/destinations';
import { canonicalPathOf, LINK_NOT_FOUND, webRedirectOf } from '../src/shell/links';
import { SECTION_CONTENT } from '../src/settings/section-screen';
import { SECTION_ICONS } from '../src/settings/sections';
import { LICENCE, SOURCE_URL } from '../src/settings/content/about';
import { openExternal } from '../src/open-external';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
// The source opens in a new tab on the web, not over the app (open-external.web.test.ts).
jest.mock('../src/open-external', () => ({ openExternal: jest.fn() }));
jest.mock('expo-linking', () => ({
  ...jest.requireActual<object>('expo-linking'),
  openURL: jest.fn(() => Promise.resolve(true)),
}));

type Language = 'ar-EG' | 'en-US';
/** Written out, not taken from the catalogs, so a wrong entry there fails a test. */
const WORDS = {
  'ar-EG': {
    settings: 'الإعدادات',
    back: 'رجوع',
    search: 'البحث في الإعدادات',
    sections: [
      'الحساب والأجهزة',
      'اللغة والمنطقة',
      'الوقت والصلاة',
      'الصلاة والمواسم',
      'يوم العمل والطاقة',
      'الإشعارات',
      'مساحات الشغل',
      'التسجيل',
      'سهولة الوصول والاستجابة',
      'الخصوصية والبيانات',
      'المساعد',
      'نماذج الذكاء الاصطناعي',
      'الاستخدام والميزانية',
      'عن دوّن',
    ],
    prayer: 'صلاه',
    twoResults: 'نتيجتين',
    none: 'مفيش إعداد بيطابق «zzz».',
    soon: 'القسم ده جاي قريب.',
    openWorkspaces: 'فتح مساحات الشغل',
    chooseHere: 'كل قسم بيتفتح هنا.',
  },
  'en-US': {
    settings: 'Settings',
    back: 'Back',
    search: 'Search settings',
    sections: [
      'Account & devices',
      'Language & region',
      'Time & prayer',
      'Prayer & seasons',
      'Workday & energy',
      'Notifications',
      'Workspaces',
      'Capture',
      'Accessibility & feedback',
      'Privacy & data',
      'Assistant',
      'AI models',
      'AI usage & budget',
      'About Dawwen',
    ],
    prayer: 'prayer',
    twoResults: '2 results',
    none: 'No setting matches “zzz”.',
    soon: 'This section is coming soon.',
    openWorkspaces: 'Open Workspaces',
    chooseHere: 'Each section opens here.',
  },
} as const;
const LANGUAGES = Object.keys(WORDS) as Language[];

const before = Dimensions.get('window');
/** The test renderer's window is 750 wide, a tablet: two panes. */
const PHONE = 390;
const resize = (width: number) =>
  act(() => {
    const window = { ...before, width };
    Dimensions.set({ window, screen: window });
  });

async function open(
  language: Language,
  initialUrl: string,
  tables: Record<string, Record<string, unknown>[]> = {},
) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({ tables });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const list = () => screen.getByTestId('settings-list');
const rowIds = () =>
  within(list())
    .queryAllByTestId(/^settings-row-/)
    .map((row) => (row.props.testID as string).slice('settings-row-'.length));
const isRowSelected = (id: string) =>
  (
    within(screen.getByTestId(`settings-row-${id}`)).getByRole('button').props as {
      accessibilityState?: { selected?: boolean };
    }
  ).accessibilityState?.selected === true;

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});
afterEach(async () => {
  await resize(before.width);
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('[T0.9-01] on a phone Settings lists every section of the IA in order; Back returns to أنا', async () => {
    await resize(PHONE);
    await open(language, '/settings');
    expect(screen).toHavePathname('/settings');
    expect(screen.getByTestId('screen-settings')).toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: words.settings })).toBeOnTheScreen();
    expect(rowIds()).toEqual(SETTINGS_SECTION_IDS);
    for (const title of words.sections) {
      expect(within(list()).getByText(title)).toBeOnTheScreen();
    }
    // The section pane is there for a wide window, and hidden on a phone.
    expect(screen.getByTestId('detail', { includeHiddenElements: true })).not.toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/me');
  });

  test('[T0.9-01] on a phone a section covers the list, its name in the bar, and Back returns to the list', async () => {
    await resize(PHONE);
    await open(language, '/settings');
    await fireEvent.press(within(screen.getByTestId('settings-row-time')).getByRole('button'));
    expect(screen).toHavePathname('/settings/time');
    expect(screen.getByTestId('screen-settings-section')).toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: words.sections[2] })).toBeOnTheScreen();
    expect(screen.getByTestId('list', { includeHiddenElements: true })).not.toBeVisible();
    expect(screen.getByTestId('settings-section-time')).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/settings');
    expect(screen.getByTestId('list')).toBeVisible();
  });

  test('[T0.9-01] a link to a section opens it with the list behind it, and the list with أنا behind it', async () => {
    await resize(PHONE);
    await open(language, '/settings/usage');
    expect(screen).toHavePathname('/settings/usage');
    expect(screen.getByRole('heading', { name: words.sections[12] })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/settings');
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/me');
  });

  test('[T0.9-01] a wide window has the list at the start and the chosen section beside it', async () => {
    await resize(1280);
    await open(language, '/settings');
    expect(screen.getByTestId('list')).toBeVisible();
    expect(screen.getByText(words.chooseHere)).toBeVisible();
    expect(screen.getByTestId('sidebar-settings').props['aria-current']).toBe('page');

    await fireEvent.press(within(screen.getByTestId('settings-row-time')).getByRole('button'));
    expect(screen).toHavePathname('/settings/time');
    // The bar still says Settings; the pane has the section's own heading.
    expect(screen.getByRole('heading', { name: words.settings })).toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: words.sections[2] })).toBeVisible();
    expect(isRowSelected('time')).toBe(true);
    expect(isRowSelected('language')).toBe(false);
    // A section of Settings lights the Settings row of the sidebar.
    expect(screen.getByTestId('sidebar-settings').props['aria-current']).toBe('page');

    await fireEvent.press(within(screen.getByTestId('settings-row-about')).getByRole('button'));
    expect(screen).toHavePathname('/settings/about');
    expect(isRowSelected('about')).toBe(true);
    expect(isRowSelected('time')).toBe(false);
    // Sections replace each other: one step back leaves Settings.
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/me');
  });

  test('[T0.9-01] settings search finds a section by a word of its name or a keyword, in either language', async () => {
    await open(language, '/settings');
    const field = screen.getByLabelText(words.search);
    await fireEvent.changeText(field, words.prayer);
    // Time & prayer (F0.9) and Prayer & seasons (F5.6), in the order of the sections.
    expect(rowIds()).toEqual(['time', 'prayer']);
    expect(screen.getByTestId('settings-search-result')).toHaveTextContent(words.twoResults);

    // A keyword of the other language: «فجر» in English, "fajr" in Arabic.
    await fireEvent.changeText(field, language === 'en-US' ? 'فجر' : 'fajr');
    expect(rowIds()).toEqual(['time', 'prayer']);

    // A name hit comes before a keyword hit: «WhatsApp» is a keyword of Notifications only.
    await fireEvent.changeText(field, 'whats');
    expect(rowIds()).toEqual(['notifications']);

    await fireEvent.changeText(field, 'zzz');
    expect(rowIds()).toEqual([]);
    expect(screen.getByTestId('settings-search-result')).toHaveTextContent(words.none);

    await fireEvent.changeText(field, '');
    expect(rowIds()).toEqual(SETTINGS_SECTION_IDS);
    expect(screen.queryByTestId('settings-search-result')).toBeNull();
  });

  test('[T0.9-01] Enter in settings search opens the first hit', async () => {
    await open(language, '/settings');
    const field = screen.getByLabelText(words.search);
    await fireEvent.changeText(field, words.prayer);
    await fireEvent(field, 'submitEditing');
    expect(screen).toHavePathname('/settings/time');
  });

  test('a section that is still coming says so; Workspaces links to its own place', async () => {
    await open(language, '/settings/capture');
    expect(screen.getByTestId('settings-soon')).toHaveTextContent(words.soon);

    await open(language, '/settings/workspaces');
    await fireEvent.press(screen.getByRole('button', { name: words.openWorkspaces }));
    expect(screen).toHavePathname('/w');
  });
});

test('Time & prayer holds the city picker (T5.6-02)', async () => {
  // The choices of the section wait for the synced settings row (T0.9-03).
  await open('en-US', '/settings/time', { user_settings: [{ location_city: null }] });
  const picker = screen.getByTestId('city-picker');
  expect(within(picker).getByRole('heading', { name: 'City' })).toBeOnTheScreen();
  expect(within(picker).getByTestId('city-eg-cairo')).toBeOnTheScreen();
  expect(screen.queryByTestId('settings-soon')).toBeNull();
});

test('Account holds passkeys, signing out, the devices and the app lock', async () => {
  await open('en-US', '/settings/account');
  expect(screen.getByTestId('open-passkeys')).toBeOnTheScreen();
  expect(screen.getByTestId('sign-out')).toBeOnTheScreen();
  // devices.test.tsx tests the list itself, app-lock.test.tsx the setting.
  expect(within(screen.getByTestId('devices')).getByText('Signed-in devices')).toBeOnTheScreen();
  expect(screen.getByTestId('app-lock-setting')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('open-passkeys'));
  expect(screen).toHavePathname('/passkeys');
});

test('About names the licence and opens the source', async () => {
  await open('ar-EG', '/settings/about');
  expect(within(screen.getByTestId('about-licence')).getByText(LICENCE)).toBeOnTheScreen();
  expect(screen.getByTestId('about-version')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'الكود المصدري' }));
  expect(openExternal).toHaveBeenCalledWith(SOURCE_URL);
});

test.each([
  ['dawwen://settings/usage', '/settings/usage'],
  ['https://dawwen.toctive.com/settings/ai-models', '/settings/ai-models'],
  ['dawwen://settings', '/settings'],
  ['dawwen://settings/letters', LINK_NOT_FOUND],
  ['dawwen://settings/usage?token=x', '/settings/usage'],
  ['dawwen://settings/USAGE', '/settings/usage'],
])('[T0.9-01] the link %s opens %s', (link, path) => {
  expect(canonicalPathOf(link)).toBe(path);
});

test('a link to a section this build does not have opens Today and says so', async () => {
  await open('en-US', '/settings/letters');
  await waitFor(() => expect(screen).toHavePathname('/today'));
  expect(await screen.findByText('That place is not here yet')).toBeOnTheScreen();
});

test('every section has an icon and its words in Arabic and English, and only shipped ones have content', () => {
  const translators = LOCALES.map((locale) => createI18n({ locale }));
  for (const section of SETTINGS_SECTIONS) {
    expect([section.id, SECTION_ICONS[section.id]]).toEqual([section.id, expect.any(String)]);
    for (const key of [section.title_key, section.summary_key, section.keywords_key]) {
      for (const { t } of translators) expect(t(keyOf(key))).not.toBe(key);
    }
  }
  for (const id of Object.keys(SECTION_CONTENT)) expect(SETTINGS_SECTION_IDS).toContain(id);
  expect(Object.keys(SECTION_CONTENT).toSorted()).toEqual([
    'about',
    'accessibility',
    'account',
    'agent',
    'ai-models',
    'language',
    'prayer',
    'time',
    'workday',
  ]);
});

test('[T0.9-01] a browser address with the section in upper case is rewritten to the canonical one', () => {
  expect(webRedirectOf('/settings/USAGE')).toBe('/settings/usage');
  expect(webRedirectOf('/settings/usage')).toBeNull();
  expect(webRedirectOf('/settings')).toBeNull();
});
