// SPDX-License-Identifier: AGPL-3.0-only
// The directory of the People list and the sections of the person page (E4 F4.4, T4.4-05), without SQLite: the screens
// read one table per query and join here.
import {
  buildDirectory,
  type DirectoryEntry,
  type DirectoryFilter,
  filterDirectory,
  isFiltered,
  type ItemRow,
  isOpenItem,
  type LinkRow,
  matchesQuery,
  NO_FILTER,
  type PersonRow,
  RECENT_MENTIONS,
  relationshipOf,
  sectionItems,
} from '../src/people/directory';

const NOW = Date.parse('2026-12-29T10:00:00Z');

const person = (id: string, display_name: string, more: Partial<PersonRow> = {}): PersonRow => ({
  id,
  display_name,
  name_alt: null,
  relationship: 'other',
  notes: null,
  last_interaction_at: null,
  ...more,
});

const PEOPLE: PersonRow[] = [
  person('p-hassan', 'حسن المخزن', { name_alt: 'Hassan', relationship: 'staff' }),
  person('p-karim', 'كريم بتاع الألوميتال', { relationship: 'supplier' }),
  person('p-mona', 'Mona', { relationship: 'client' }),
  person('p-ali', 'أبو علي', { relationship: 'family' }),
];

/** The aliases the server wrote: the names of each row, and the ones the user added. */
const ALIASES = [
  {
    entity_id: 'p-hassan',
    alias: 'الواد حسن',
    alias_norm: 'حسن',
    source: 'user',
    expires_at: null,
  },
  { entity_id: 'p-hassan', alias: '7assan', alias_norm: 'حasan', source: 'user', expires_at: null },
  { entity_id: 'p-karim', alias: 'Kareem', alias_norm: 'karim', source: 'user', expires_at: null },
  // A variant the server generated (F2.6 Behavior 5): found by the search, not listed on the page.
  {
    entity_id: 'p-hassan',
    alias: 'Hassouna',
    alias_norm: 'hasona',
    source: 'pipeline',
    expires_at: null,
  },
  // Renamed long ago: the old name stopped routing.
  {
    entity_id: 'p-mona',
    alias: 'Mona Old',
    alias_norm: 'mona old',
    source: 'user',
    expires_at: '2026-01-01T00:00:00Z',
  },
];

const LINKS = [
  { person_id: 'p-hassan', workspace_id: 'w-restaurant', role_title: 'مدير المخزن' },
  { person_id: 'p-hassan', workspace_id: 'w-studio', role_title: null },
  { person_id: 'p-karim', workspace_id: 'w-studio', role_title: null },
  { person_id: 'p-mona', workspace_id: 'w-restaurant', role_title: null },
];

const item = (id: string, more: Partial<ItemRow> = {}): ItemRow => ({
  id,
  workspace_id: 'w-restaurant',
  type: 'task',
  title: id,
  status: 'todo',
  due_date: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...more,
});
const link = (item_id: string, person_id: string, role: string): LinkRow => ({
  item_id,
  person_id,
  role,
});

function directory(): DirectoryEntry[] {
  return buildDirectory({
    people: PEOPLE,
    links: LINKS,
    aliases: ALIASES,
    waitingLinks: [
      link('i-1', 'p-hassan', 'waiting_on'),
      link('i-2', 'p-hassan', 'waiting_on'),
      link('i-3', 'p-karim', 'waiting_on'),
      // Another role is no waiting.
      link('i-4', 'p-mona', 'requester'),
    ],
    waitingItems: [
      item('i-1'),
      item('i-2', { status: 'waiting' }),
      item('i-3', { status: 'done' }),
      item('i-4'),
    ],
    now: NOW,
  });
}

const ids = (entries: readonly DirectoryEntry[]) => entries.map((entry) => entry.id);
const find = (filter: Partial<DirectoryFilter>, locale = 'ar') =>
  ids(filterDirectory(directory(), { ...NO_FILTER, ...filter }, locale));

describe('search', () => {
  test.each([
    ['the Arabic name', 'حسن'],
    ['with harakat', 'حَسَن'],
    ['with a title the matching drops', 'الواد حسن'],
    ['in Latin letters', 'Hassan'],
    ['in another Latin spelling', 'hasan'],
    ['in Franco', '7assan'],
    ['half typed', 'حس'],
    ['half typed in Franco', '7a'],
    ['with spaces around it', '  Hassan '],
  ])('[F4.4-AC1] %s finds Hassan', (_, query) => {
    expect(find({ query })).toEqual(['p-hassan']);
  });

  test('a name given only as an alias finds its person, in its own spelling', () => {
    expect(find({ query: 'kareem' })).toEqual(['p-karim']);
    expect(find({ query: 'karim' })).toEqual(['p-karim']);
  });

  test('a person made offline, with no aliases yet, is found by the names of the row', () => {
    const offline = buildDirectory({
      people: [person('p-new', 'سعيد', { name_alt: 'Said' })],
      links: [],
      aliases: [],
      waitingLinks: [],
      waitingItems: [],
      now: NOW,
    });
    expect(offline.filter((entry) => matchesQuery(entry, 'said'))).toHaveLength(1);
    expect(offline.filter((entry) => matchesQuery(entry, 'سعيد'))).toHaveLength(1);
  });

  test('a kunya is a name of its own', () => {
    expect(find({ query: 'ابو علي' })).toEqual(['p-ali']);
  });

  test('an expired alias no longer finds its person', () => {
    expect(find({ query: 'Mona Old' })).toEqual([]);
    expect(find({ query: 'Mona' })).toEqual(['p-mona']);
  });

  test('an empty query keeps everybody, sorted by name in the language of the interface', () => {
    expect(find({ query: '' })).toEqual(['p-ali', 'p-hassan', 'p-karim', 'p-mona']);
  });
});

describe('filters', () => {
  test('by relationship', () => {
    expect(find({ relationship: 'staff' })).toEqual(['p-hassan']);
    expect(find({ relationship: 'partner' })).toEqual([]);
  });

  test('by business: one person can be in two', () => {
    expect(find({ workspaceId: 'w-studio' })).toEqual(['p-hassan', 'p-karim']);
    expect(find({ workspaceId: 'w-restaurant' })).toEqual(['p-hassan', 'p-mona']);
  });

  test('the personal workspace also holds people linked to no business (F4.4 edge case)', () => {
    expect(find({ workspaceId: 'w-personal', personalWorkspaceId: 'w-personal' })).toEqual([
      'p-ali',
    ]);
  });

  test('waiting keeps the people with something open waiting on them', () => {
    expect(find({ isWaiting: true })).toEqual(['p-hassan']);
    expect(directory().find((entry) => entry.id === 'p-hassan')?.waiting).toBe(2);
  });

  test('filters and the search combine', () => {
    expect(find({ query: 'hassan', relationship: 'client' })).toEqual([]);
    expect(find({ query: 'hassan', workspaceId: 'w-studio', isWaiting: true })).toEqual([
      'p-hassan',
    ]);
  });

  test('whether anything is filtered', () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, query: '   ' })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, query: 'x' })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, isWaiting: true })).toBe(true);
  });
});

test('the page lists the other names, not the ones already shown nor generated variants', () => {
  const hassan = directory().find((entry) => entry.id === 'p-hassan');
  expect(hassan?.aliases).toEqual(['الواد حسن', '7assan']);
  expect(hassan?.keys).toEqual(expect.arrayContaining(['hasona']));
  expect(hassan?.workspaceIds).toEqual(['w-restaurant', 'w-studio']);
});

test('an unknown relationship reads as other', () => {
  expect(relationshipOf('staff')).toBe('staff');
  expect(relationshipOf('neighbour')).toBe('other');
});

test('open is anything not done or cancelled; a note has no status and is open', () => {
  expect(isOpenItem({ status: 'todo' })).toBe(true);
  expect(isOpenItem({ status: 'waiting' })).toBe(true);
  expect(isOpenItem({ status: 'done' })).toBe(false);
  expect(isOpenItem({ status: 'cancelled' })).toBe(false);
  expect(isOpenItem({ status: null })).toBe(true);
});

describe('sections of the person page', () => {
  const ITEMS = [
    item('w-open-1', { workspace_id: 'w-restaurant', due_date: '2027-01-05' }),
    item('w-open-2', { workspace_id: 'w-studio', status: 'in_progress', due_date: '2027-01-02' }),
    item('w-open-3', { workspace_id: 'w-studio', status: 'waiting' }),
    item('w-done', { status: 'done' }),
    item('w-cancelled', { status: 'cancelled' }),
    item('owed', { status: 'todo' }),
    item('assigned', { status: 'todo' }),
    item('other-person'),
  ];
  const LINKED = [
    link('w-open-1', 'p-hassan', 'waiting_on'),
    link('w-open-2', 'p-hassan', 'waiting_on'),
    link('w-open-3', 'p-hassan', 'waiting_on'),
    link('w-done', 'p-hassan', 'waiting_on'),
    link('w-cancelled', 'p-hassan', 'waiting_on'),
    link('owed', 'p-hassan', 'requester'),
    // Two roles on one item: in both sections.
    link('assigned', 'p-hassan', 'assignee'),
    link('assigned', 'p-hassan', 'mentioned'),
    link('other-person', 'p-karim', 'waiting_on'),
  ];

  test('[F4.4-AC5] "مستنيه منه" lists exactly the open waiting_on items of the person, across all businesses', () => {
    const sections = sectionItems(LINKED, ITEMS, 'p-hassan');
    // The nearest due date first, then those without one.
    expect(sections.waiting.map((i) => i.id)).toEqual(['w-open-2', 'w-open-1', 'w-open-3']);
    expect(new Set(sections.waiting.map((i) => i.workspace_id))).toEqual(
      new Set(['w-restaurant', 'w-studio']),
    );
  });

  test('each role has its section', () => {
    const sections = sectionItems(LINKED, ITEMS, 'p-hassan');
    expect(sections.owed.map((i) => i.id)).toEqual(['owed']);
    expect(sections.assigned.map((i) => i.id)).toEqual(['assigned']);
    expect(sections.mentioned.map((i) => i.id)).toEqual(['assigned']);
  });

  test('a link to an item the device does not have shows nothing', () => {
    expect(
      sectionItems([link('gone', 'p-hassan', 'waiting_on')], ITEMS, 'p-hassan').waiting,
    ).toEqual([]);
  });

  test('mentioned shows the latest mentions, closed ones too, up to its limit', () => {
    const mentions = Array.from({ length: RECENT_MENTIONS + 3 }, (_, n) =>
      item(`m-${String(n).padStart(2, '0')}`, {
        status: n % 2 ? 'done' : 'todo',
        updated_at: `2026-12-${String(n + 1).padStart(2, '0')}T00:00:00Z`,
      }),
    );
    const sections = sectionItems(
      mentions.map((m) => link(m.id, 'p-hassan', 'mentioned')),
      mentions,
      'p-hassan',
    );
    expect(sections.mentioned).toHaveLength(RECENT_MENTIONS);
    expect(sections.mentioned[0]?.id).toBe('m-12');
    expect(sections.mentioned.some((m) => m.status === 'done')).toBe(true);
  });
});
