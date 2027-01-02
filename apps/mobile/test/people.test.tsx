// SPDX-License-Identifier: AGPL-3.0-only
// The People list and the person page (E4 F4.4, T4.4-05) in Arabic and English, on what the device has synced. The
// joins are tested in people-directory.test.ts; here the screens: search, filters, sections, empty states and links.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';
import type { TestInstance } from 'test-renderer';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { personSections, registerPersonSection, SectionFrame } from '../src/people/sections';
// The person page registers the Facts section (T4.4-15) when it loads; the slot test reads the list before that.
import '../src/people/facts-section';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

const HASSAN = '01900000-0000-7000-8000-0000000000a1';
const KARIM = '01900000-0000-7000-8000-0000000000a2';
const SAMIA = '01900000-0000-7000-8000-0000000000a3';

const WORKSPACES = [
  { id: 'w-personal', name: 'شخصي', kind: 'personal', color: 'green', icon: 'user' },
  { id: 'w-kitchen', name: 'مطبخ تجريبي', kind: 'business', color: 'orange', icon: 'utensils' },
  { id: 'w-studio', name: 'Example Studio', kind: 'business', color: 'blue', icon: 'palette' },
];

const PEOPLE = [
  {
    id: HASSAN,
    display_name: 'حسن المخزن',
    name_alt: 'Hassan',
    relationship: 'staff',
    notes: 'بيستلم البضاعة الصبح.',
    last_interaction_at: null,
  },
  {
    id: KARIM,
    display_name: 'كريم الألوميتال',
    name_alt: null,
    relationship: 'supplier',
    notes: null,
    last_interaction_at: null,
  },
  {
    id: SAMIA,
    display_name: 'سامية',
    name_alt: null,
    relationship: 'family',
    notes: null,
    last_interaction_at: null,
  },
];

const PERSON_WORKSPACES = [
  { person_id: HASSAN, workspace_id: 'w-kitchen', role_title: 'مدير المخزن' },
  { person_id: HASSAN, workspace_id: 'w-studio', role_title: null },
  { person_id: KARIM, workspace_id: 'w-studio', role_title: null },
];

const ALIASES = [
  { entity_id: HASSAN, alias: 'الواد حسن', alias_norm: 'حسن', source: 'user', expires_at: null },
  { entity_id: HASSAN, alias: '7assan', alias_norm: 'حasan', source: 'user', expires_at: null },
  {
    entity_id: HASSAN,
    alias: 'Hassouna',
    alias_norm: 'hasona',
    source: 'pipeline',
    expires_at: null,
  },
];

const task = (id: string, title: string, workspace_id: string, status: string) => ({
  id,
  workspace_id,
  type: 'task',
  title,
  status,
  due_date: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});

const ITEMS = [
  task('i-stock', 'استنى حسن يبعت الجرد', 'w-kitchen', 'todo'),
  task('i-invoice', 'Hassan sends the invoice', 'w-studio', 'waiting'),
  task('i-old', 'جرد الشهر اللي فات', 'w-kitchen', 'done'),
  task('i-owed', 'أبعت لحسن السلفة', 'w-kitchen', 'todo'),
  task('i-karim', 'كريم يركّب الشباك', 'w-studio', 'todo'),
];

const ITEM_PEOPLE = [
  { item_id: 'i-stock', person_id: HASSAN, role: 'waiting_on' },
  { item_id: 'i-invoice', person_id: HASSAN, role: 'waiting_on' },
  { item_id: 'i-old', person_id: HASSAN, role: 'waiting_on' },
  { item_id: 'i-owed', person_id: HASSAN, role: 'requester' },
  { item_id: 'i-karim', person_id: KARIM, role: 'waiting_on' },
];

const TABLES = {
  people: PEOPLE,
  person_workspaces: PERSON_WORKSPACES,
  entity_aliases: ALIASES,
  workspaces: WORKSPACES,
  items: ITEMS,
  item_people: ITEM_PEOPLE,
};

const WORDS = {
  'ar-EG': {
    direction: 'rtl',
    people: 'الناس',
    search: 'بحث في الناس',
    staff: 'موظف',
    waitingFilter: 'في الانتظار',
    count: (n: number) => ({ 1: 'شخص واحد', 2: 'شخصين', 3: '3 أشخاص' })[n],
    noMatch: 'مفيش حد بالاسم ده أو في الفلاتر دي.',
    clear: 'مسح البحث والفلاتر',
    empty: 'لسه مفيش ناس هنا. أول شخص يتضاف هيظهر هنا.',
    add: 'إضافة شخص',
    editPerson: 'تعديل شخص',
    personNames: 'الأسماء والألقاب',
    waiting: 'مستنيه منه',
    owed: 'عليّا ليه',
    nothing: 'مفيش حاجة هنا.',
    missing: 'الشخص ده مش موجود.',
    edit: 'تعديل',
    names: 'الأسماء',
    aliases: 'أسماء تانية',
    waitingBadge: 'في الانتظار: 2',
    todo: 'للتنفيذ',
    details: 'التفاصيل',
    back: 'رجوع',
  },
  'en-US': {
    direction: 'ltr',
    people: 'People',
    search: 'Search people',
    staff: 'Staff',
    waitingFilter: 'Waiting on them',
    count: (n: number) => (n === 1 ? '1 person' : `${String(n)} people`),
    noMatch: 'Nobody matches this name or these filters.',
    clear: 'Clear search and filters',
    empty: 'No people here yet — add the first person you work with.',
    add: 'Add a person',
    editPerson: 'Edit person',
    personNames: 'Names and nicknames',
    waiting: 'Waiting on them',
    owed: 'I owe them',
    nothing: 'Nothing here.',
    missing: 'This person is not here.',
    edit: 'Edit',
    names: 'Names',
    aliases: 'Other names',
    waitingBadge: 'Waiting: 2',
    todo: 'To do',
    details: 'Details',
    back: 'Back',
  },
} as const;
const LANGUAGES = Object.keys(WORDS) as Language[];

let fake: ReturnType<typeof createFakeClient>;

async function open(language: Language, initialUrl: string, state: Partial<FakeState> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient({ sync: SYNCED, tables: TABLES, ...state });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const rows = (): string[] =>
  within(screen.getByTestId('people-list'))
    .queryAllByTestId(/^person-/)
    .map((row) => (row.props as { testID: string }).testID.replace('person-', ''));
const count = () => (screen.getByTestId('people-count').props as { children: string }).children;
const direction = () => /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1];
const search = (text: string) => fireEvent.changeText(screen.getByTestId('people-search'), text);

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

/** The host views under an element that have a role, as a browser exposes them to a screen reader. */
function withRole(element: TestInstance, role: string): TestInstance[] {
  return element.queryAll((node) => node.props.role === role);
}

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('the list shows everybody by name, with relationship, businesses and what waits on them', async () => {
    await open(language, '/people');
    expect(screen.getByRole('heading', { name: words.people })).toBeOnTheScreen();
    expect(rows()).toHaveLength(3);
    const hassan = screen.getByTestId(`person-${HASSAN}`);
    expect(within(hassan).getByText('حسن المخزن')).toBeOnTheScreen();
    expect(
      within(hassan).getByText(`${words.staff} · مطبخ تجريبي · Example Studio`),
    ).toBeOnTheScreen();
    // Two open items wait on Hassan; the done one does not count.
    expect(within(hassan).getByText(words.waitingBadge)).toBeOnTheScreen();
    expect(count()).toBe(words.count(3));
    expect(direction()).toBe(words.direction);
  });

  test.each(['7assan', 'Hassan', 'الواد حسن', 'حَسَن'])(
    'searching "%s" finds Hassan by any of his names',
    async (query) => {
      await open(language, '/people');
      await search(query);
      expect(rows()).toEqual([HASSAN]);
      expect(count()).toBe(words.count(1));
    },
  );

  test('nobody matching says so, and one press clears the search and the filters', async () => {
    await open(language, '/people');
    await fireEvent.press(screen.getByTestId('filter-relationship-staff'));
    await search('nobody');
    expect(screen.getByText(words.noMatch)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: words.clear }));
    expect(rows()).toHaveLength(3);
    expect(screen.getByTestId('people-search')).toHaveProp('value', '');
  });

  test('a relationship filter is a checkbox that keeps one kind of person', async () => {
    await open(language, '/people');
    const staff = screen.getByRole('checkbox', { name: words.staff });
    await fireEvent.press(staff);
    expect(staff).toBeChecked();
    expect(rows()).toEqual([HASSAN]);
    await fireEvent.press(staff);
    expect(rows()).toHaveLength(3);
  });

  test('a business filter keeps its people; Personal also holds those linked to no business', async () => {
    await open(language, '/people');
    const group = screen.getByTestId('filter-business');
    await fireEvent.press(within(group).getByRole('checkbox', { name: 'Example Studio' }));
    expect(rows().sort()).toEqual([HASSAN, KARIM].sort());
    await fireEvent.press(within(group).getByRole('checkbox', { name: 'شخصي' }));
    expect(rows()).toEqual([SAMIA]);
  });

  test('a link with ?filter=waiting keeps the people something waits on, and the chip turns it off', async () => {
    await open(language, '/people?filter=waiting');
    const chip = screen.getByRole('checkbox', { name: words.waitingFilter });
    expect(chip).toBeChecked();
    expect(rows().sort()).toEqual([HASSAN, KARIM].sort());
    await fireEvent.press(chip);
    expect(rows()).toHaveLength(3);
    expect(screen).toHavePathname('/people');
  });

  test('[F4.4-AC9] with nobody yet, People shows its empty state and "add a person" opens the editor', async () => {
    await open(language, '/people', { tables: { ...TABLES, people: [] } });
    const empty = screen.getByTestId('empty-people');
    expect(within(empty).getByText(words.empty)).toBeOnTheScreen();
    await fireEvent.press(within(empty).getByRole('button', { name: words.add }));
    expect(screen).toHavePathname('/people/new');
    expect(screen.getByTestId('person-editor')).toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: words.add })).toBeOnTheScreen();
  });

  test('[F4.4-AC9] offline, the empty state is the same: People reads the device only', async () => {
    await open(language, '/people', {
      tables: { ...TABLES, people: [] },
      sync: { ...SYNCED, connected: false },
    });
    expect(within(screen.getByTestId('empty-people')).getByText(words.empty)).toBeOnTheScreen();
  });

  test('a row opens the person page, and Back returns to the list', async () => {
    await open(language, '/people');
    await fireEvent.press(within(screen.getByTestId(`person-${KARIM}`)).getByRole('button'));
    expect(screen).toHavePathname(`/people/${KARIM}`);
    expect(screen.getByRole('heading', { name: 'كريم الألوميتال' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/people');
  });

  test('[F4.4-AC5] the person page has the header and lists exactly the open items waiting on him, across businesses', async () => {
    await open(language, `/people/${HASSAN}`);
    expect(screen.getByRole('heading', { name: 'حسن المخزن' })).toBeOnTheScreen();
    const header = screen.getByTestId('person-header');
    expect(within(header).getByText('Hassan')).toBeOnTheScreen();
    expect(within(header).getByText(words.staff)).toBeOnTheScreen();
    expect(within(header).getByText('مدير المخزن')).toBeOnTheScreen();
    const aliases = within(header).getByTestId('person-aliases');
    expect(within(aliases).getByText(words.aliases)).toBeOnTheScreen();
    expect(within(aliases).getByText('7assan')).toBeOnTheScreen();
    // A generated variant (F2.6 Behavior 5) is no name the owner gave.
    expect(within(aliases).queryByText('Hassouna')).toBeNull();

    const waiting = screen.getByTestId('section-waiting');
    expect(within(waiting).getByRole('heading', { name: words.waiting })).toBeOnTheScreen();
    const shown = within(waiting)
      .getAllByTestId(/^item-/)
      .map((row) => (row.props as { testID: string }).testID);
    expect(shown.sort()).toEqual(['item-i-invoice', 'item-i-stock']);
    // One item of the list per row: the chips of a row are a group in it, not a list of their own. (The views of a list
    // are not accessible elements in Jest, so they are found by their role here, as a browser exposes them.)
    expect(withRole(waiting, 'listitem')).toHaveLength(2);
    expect(withRole(waiting, 'list')).toHaveLength(1);
    expect(withRole(waiting, 'group').map((group) => group.props['aria-label'] as string)).toEqual([
      words.details,
      words.details,
    ]);
    expect(within(waiting).getByText('Hassan sends the invoice')).toBeOnTheScreen();
    // An item row (F4.2 Behavior 7): the workspace under the title, the status as its chip.
    const stock = within(waiting).getByTestId('item-i-stock');
    expect(within(stock).getByText('مطبخ تجريبي')).toBeOnTheScreen();
    expect(within(stock).getByTestId('chip-status')).toHaveTextContent(words.todo);
    expect(within(waiting).queryByText('جرد الشهر اللي فات')).toBeNull();
    expect(within(waiting).queryByText('كريم يركّب الشباك')).toBeNull();

    const owed = screen.getByTestId('section-owed');
    expect(within(owed).getByRole('heading', { name: words.owed })).toBeOnTheScreen();
    expect(within(owed).getByText('أبعت لحسن السلفة')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('section-assigned')).getByText(words.nothing),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('section-notes')).getByText('بيستلم البضاعة الصبح.'),
    ).toBeOnTheScreen();
  });

  test('the sections come in the order of F4.4 Behavior 5', async () => {
    await open(language, `/people/${HASSAN}`);
    const order = screen
      .getAllByTestId(/^section-[a-z]+$/)
      .map((section) => (section.props as { testID: string }).testID);
    expect(order).toEqual([
      'section-waiting',
      'section-owed',
      'section-assigned',
      'section-mentioned',
      'section-notes',
      'section-facts',
    ]);
  });

  test('Edit and Names open the editor and the names screen of the person', async () => {
    await open(language, `/people/${HASSAN}`);
    await fireEvent.press(screen.getByRole('button', { name: words.edit }));
    expect(screen).toHavePathname(`/people/${HASSAN}/edit`);
    expect(screen.getByRole('heading', { name: words.editPerson })).toBeOnTheScreen();
    expect(screen.getByTestId('person-field-name')).toHaveProp('value', 'حسن المخزن');
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    await fireEvent.press(screen.getByRole('button', { name: words.names }));
    expect(screen).toHavePathname(`/people/${HASSAN}/names`);
    expect(screen.getByRole('heading', { name: words.personNames })).toBeOnTheScreen();
    expect(screen.getByTestId('person-names-screen')).toBeOnTheScreen();
  });

  test('a link to somebody this device does not have says so', async () => {
    await open(language, '/people/01900000-0000-7000-8000-0000000000ff');
    expect(within(screen.getByTestId('empty-person')).getByText(words.missing)).toBeOnTheScreen();
  });
});

test('while the first sync runs, the list and the page load instead of saying nobody is there', async () => {
  await open('en-US', '/people', { tables: {}, sync: { ...SYNCED, hasSynced: false } });
  expect(screen.getByLabelText('Loading people…')).toBeOnTheScreen();
  expect(screen.queryByTestId('empty-people')).toBeNull();
  await act(() => fake.set({ tables: TABLES }));
  expect(rows()).toHaveLength(3);

  await open('en-US', `/people/${HASSAN}`, { tables: {}, sync: { ...SYNCED, hasSynced: false } });
  expect(screen.getByTestId('person-loading')).toBeOnTheScreen();
  expect(screen.queryByTestId('empty-person')).toBeNull();
});

test('on a wide window the page keeps its sections, next to the sidebar', async () => {
  const before = Dimensions.get('window');
  const resize = (width: number) =>
    act(() => {
      const window = { ...before, width };
      Dimensions.set({ window, screen: window });
    });
  await resize(1280);
  try {
    await open('en-US', `/people/${HASSAN}`);
    expect(screen.getByTestId('sidebar')).toBeOnTheScreen();
    expect(screen.getByTestId('section-waiting')).toBeOnTheScreen();
  } finally {
    await resize(before.width);
  }
});

describe('section slots', () => {
  test('a later feature adds its section at its order, and an id is taken once', async () => {
    function Facts() {
      return (
        <SectionFrame id="facts-test" title="Facts">
          {null}
        </SectionFrame>
      );
    }
    registerPersonSection({ id: 'facts-test', order: 65, Component: Facts });
    expect(personSections().map((section) => section.id)).toEqual([
      'waiting',
      'owed',
      'assigned',
      'mentioned',
      'notes',
      'facts-test',
      'facts',
    ]);
    expect(() => registerPersonSection({ id: 'facts-test', order: 80, Component: Facts })).toThrow(
      /twice/,
    );
    await open('en-US', `/people/${HASSAN}`);
    expect(
      within(screen.getByTestId('section-facts-test')).getByText('Nothing here.'),
    ).toBeOnTheScreen();
  });
});
