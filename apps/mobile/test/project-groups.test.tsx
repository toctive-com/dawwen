// SPDX-License-Identifier: AGPL-3.0-only
// The group manager of a workspace (E4 F4.2 Behavior 2, T4.2-09) in Arabic and English, on what the device has synced:
// the groups in their order with their projects, create, rename, move, delete (which ungroups and never deletes the
// projects) with its undo, and the group of each project. The planning is tested in project-groups-model.test.ts.
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { type HostInstance, View } from 'react-native';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { items as stored, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

const KITCHEN = '01900000-0000-7000-8000-0000000000b1';
const OLD_SHOP = '01900000-0000-7000-8000-0000000000b3';
const BRANCHES = '01900000-0000-7000-8000-0000000000c1';
const MARKETING = '01900000-0000-7000-8000-0000000000c2';
const OPENING = '01900000-0000-7000-8000-0000000000d1';
const ADS = '01900000-0000-7000-8000-0000000000d2';
const LOOSE = '01900000-0000-7000-8000-0000000000d3';
const OLD = '01900000-0000-7000-8000-0000000000d4';
const NEW_ID = '019b6a00-0000-7000-8000-000000000001';

const workspace = (id: string, name: string, sort_key: string, archived_at: string | null) => ({
  id,
  name,
  name_alt: null,
  kind: 'business',
  color: 'orange',
  icon: 'utensils',
  vocabulary: [],
  sort_key,
  archived_at,
});

const project = (id: string, name: string, group_id: string | null, status = 'active') => ({
  id,
  workspace_id: KITCHEN,
  group_id,
  goal_id: null,
  name,
  status,
  sort_key: name,
});

const TABLES = {
  workspaces: [
    workspace(KITCHEN, 'مطبخ تجريبي', 'a1', null),
    workspace(OLD_SHOP, 'ورشة قديمة', 'a2', '2026-12-01T10:00:00.000Z'),
  ],
  project_groups: [
    { id: MARKETING, workspace_id: KITCHEN, name: 'التسويق', sort_key: 'b' },
    { id: BRANCHES, workspace_id: KITCHEN, name: 'الفروع', sort_key: 'a' },
  ],
  projects: [
    project(OPENING, 'افتتاح فرع التجمع', BRANCHES),
    project(ADS, 'Ramadan ads', MARKETING),
    project(LOOSE, 'تجديد المنيو', null),
    // Archived: not offered a group, but a delete ungroups it too.
    project(OLD, 'فرع قديم', BRANCHES, 'archived'),
  ],
  items: [],
};

/** What `project_group.delete` of «الفروع» records on the device (the fake client names every command `command`). */
const NOW = '2027-01-01T10:00:00.000Z';
const DELETE_LOG = [
  [OPENING, 'projects', { group_id: BRANCHES }, { group_id: null }],
  [OLD, 'projects', { group_id: BRANCHES }, { group_id: null }],
  [BRANCHES, 'project_groups', { deleted_at: null }, { deleted_at: NOW }],
].map(([entity_id, entity_type, before, after], n) => ({
  id: `command:${String(n + 1)}`,
  command_id: 'command',
  seq: n + 1,
  entity_type,
  entity_id,
  before: JSON.stringify(before),
  after: JSON.stringify(after),
}));

const WORDS = {
  'ar-EG': {
    direction: 'rtl',
    heading: 'مجموعات المشاريع',
    two: 'مشروعين',
    one: 'مشروع واحد',
    manage: 'إدارة المجموعات',
    newGroup: 'مجموعة جديدة',
    name: 'اسم المجموعة',
    required: 'الاسم مطلوب.',
    created: 'المجموعة «العروض» اتعملت',
    more: (name: string) => `إجراءات «${name}»`,
    rename: 'تغيير الاسم',
    renamed: 'الاسم اتغيّر لـ«الفروع الجديدة»',
    moveDown: 'نقل لأسفل',
    moved: '«الفروع» اتنقلت',
    delete: 'حذف',
    deleteTitle: 'حذف «الفروع»؟',
    deleteMessage: 'مشروعين هيفضلوا من غير مجموعة، ومش هيتحذفوا.',
    deleted: '«الفروع» اتحذفت',
    partial: 'مشروع واحد مرجعش للمجموعة: اتحذف أو اتنقل لشغل تاني.',
    undo: 'تراجع',
    groupOf: (name: string) => `مجموعة «${name}»`,
    noGroup: 'من غير مجموعة',
    regrouped: '«تجديد المنيو» اتنقل لـ«التسويق»',
    missing: 'الشغل ده مش موجود.',
    empty: 'مفيش مجموعات لسه.',
  },
  'en-US': {
    direction: 'ltr',
    heading: 'Project groups',
    two: '2 projects',
    one: '1 project',
    manage: 'Manage groups',
    newGroup: 'New group',
    name: 'Group name',
    required: 'A name is needed.',
    created: 'Group “العروض” created',
    more: (name: string) => `Actions for “${name}”`,
    rename: 'Rename',
    renamed: 'Renamed to “الفروع الجديدة”',
    moveDown: 'Move down',
    moved: '“الفروع” moved',
    delete: 'Delete',
    deleteTitle: 'Delete “الفروع”?',
    deleteMessage: '2 projects stay without a group; they are not deleted.',
    deleted: '“الفروع” deleted',
    partial:
      '1 project did not go back into the group: it was deleted or moved to another workspace.',
    undo: 'Undo',
    groupOf: (name: string) => `Group of “${name}”`,
    noGroup: 'No group',
    regrouped: '“تجديد المنيو” moved to “التسويق”',
    missing: 'This workspace is not here.',
    empty: 'No groups yet.',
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

const GROUPS_URL = `/w/${KITCHEN}/groups`;
const writes = () =>
  jest
    .mocked(fake.client.write)
    .mock.calls.map(([command, args]) => [command.name, args] as [string, unknown]);
const direction = () => /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1];

/** Jest has no layout: a menu asks where its button is. */
async function chooseAction(name: string, menu: string) {
  const native = View.prototype as Pick<HostInstance, 'measureInWindow'>;
  const measure = jest.spyOn(native, 'measureInWindow').mockImplementation((answer) => {
    answer(300, 100, 48, 48);
  });
  try {
    await fireEvent.press(screen.getByRole('button', { name: menu }));
    await fireEvent.press(await screen.findByRole('menuitem', { name }));
  } finally {
    measure.mockRestore();
  }
}

async function pressUndo(words: (typeof WORDS)[Language]) {
  const toast = within(await screen.findByTestId('toast'));
  await fireEvent.press(toast.getByRole('button', { name: words.undo }));
}

beforeEach(() => {
  stored.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('the groups in their order, each with how many projects it has, and the group of each project', async () => {
    await open(language, GROUPS_URL);
    expect(screen.getByRole('heading', { name: words.heading })).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('groups'))
        .getAllByTestId(/^group-row-/)
        .map((row) => (row.props as { testID: string }).testID),
    ).toEqual([`group-row-${BRANCHES}`, `group-row-${MARKETING}`]);
    expect(
      within(screen.getByTestId(`group-row-${BRANCHES}`)).getByText(words.two),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`group-row-${MARKETING}`)).getByText(words.one),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`group-project-${LOOSE}`)).getByText(words.noGroup),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId(`group-project-${OLD}`)).toBeNull();
    expect(direction()).toBe(words.direction);
  });

  test("the workspace's project list opens the group manager", async () => {
    await open(language, `/w/${KITCHEN}`);
    await fireEvent.press(screen.getByRole('button', { name: words.manage }));
    expect(screen).toHavePathname(GROUPS_URL);
  });

  test('a new group needs a name and goes after the last one', async () => {
    await open(language, GROUPS_URL);
    await fireEvent.press(screen.getByRole('button', { name: words.newGroup }));
    await fireEvent.press(await screen.findByTestId('group-save'));
    expect(await screen.findByText(words.required)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText(words.name), 'العروض');
    await fireEvent.press(screen.getByTestId('group-save'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [[name, args]] = writes() as [[string, { sort_key: string }]];
    expect(name).toBe('project_group.create');
    expect(args).toMatchObject({ id: NEW_ID, workspace_id: KITCHEN, name: 'العروض' });
    expect(args.sort_key > 'b').toBe(true);
    expect(await screen.findByText(words.created)).toBeOnTheScreen();
  });

  test('a rename is one command, and its undo puts the old name back', async () => {
    await open(language, GROUPS_URL);
    await chooseAction(words.rename, words.more('الفروع'));
    await fireEvent.changeText(await screen.findByLabelText(words.name), 'الفروع الجديدة');
    await fireEvent.press(screen.getByTestId('group-save'));
    await waitFor(() =>
      expect(writes()).toEqual([
        ['project_group.update', { id: BRANCHES, patch: { name: 'الفروع الجديدة' } }],
      ]),
    );
    expect(await screen.findByText(words.renamed)).toBeOnTheScreen();
    await pressUndo(words);
    await waitFor(() =>
      expect(writes().at(-1)).toEqual([
        'project_group.update',
        { id: BRANCHES, patch: { name: 'الفروع' } },
      ]),
    );
  });

  test('moving a group down changes its key, and the undo puts the old keys back', async () => {
    await open(language, GROUPS_URL);
    await chooseAction(words.moveDown, words.more('الفروع'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [[name, args]] = writes() as [[string, { id: string; patch: { sort_key: string } }]];
    expect(name).toBe('project_group.update');
    expect(args.id).toBe(BRANCHES);
    expect(args.patch.sort_key > 'b').toBe(true);
    expect(await screen.findByText(words.moved)).toBeOnTheScreen();
    await pressUndo(words);
    await waitFor(() =>
      expect(writes().at(-1)).toEqual([
        'project_group.update',
        { id: BRANCHES, patch: { sort_key: 'a' } },
      ]),
    );
  });

  test('a delete says its projects stay, and its undo puts the group and its projects back', async () => {
    await open(language, GROUPS_URL, { tables: { ...TABLES, local_action_log: DELETE_LOG } });
    await chooseAction(words.delete, words.more('الفروع'));
    expect(await screen.findByText(words.deleteTitle)).toBeOnTheScreen();
    expect(screen.getByText(words.deleteMessage)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('group-delete-ok'));
    await waitFor(() => expect(writes()).toEqual([['project_group.delete', { id: BRANCHES }]]));
    expect(await screen.findByText(words.deleted)).toBeOnTheScreen();
    await pressUndo(words);
    await waitFor(() =>
      expect(writes().slice(1)).toEqual([
        ['project_group.restore', { id: BRANCHES }],
        ['project.regroup', { id: OPENING, group_id: BRANCHES }],
        ['project.regroup', { id: OLD, group_id: BRANCHES }],
      ]),
    );
  });

  test('an undo of a delete puts back the projects it can, and says which it could not', async () => {
    await open(language, GROUPS_URL, { tables: { ...TABLES, local_action_log: DELETE_LOG } });
    await chooseAction(words.delete, words.more('الفروع'));
    await fireEvent.press(await screen.findByTestId('group-delete-ok'));
    expect(await screen.findByText(words.deleted)).toBeOnTheScreen();
    // The first project was deleted on another device meanwhile: its regroup is refused, the next one still runs.
    jest
      .mocked(fake.client.write)
      .mockImplementation((command, args) =>
        command.name === 'project.regroup' && (args as { id: string }).id === OPENING
          ? Promise.reject(new Error('E_NOT_FOUND'))
          : Promise.resolve('command'),
      );
    await pressUndo(words);
    expect(await screen.findByText(words.partial)).toBeOnTheScreen();
    expect(writes().slice(1)).toEqual([
      ['project_group.restore', { id: BRANCHES }],
      ['project.regroup', { id: OPENING, group_id: BRANCHES }],
      ['project.regroup', { id: OLD, group_id: BRANCHES }],
    ]);
  });

  test("a project's group is chosen from its menu, and the undo takes it back out", async () => {
    await open(language, GROUPS_URL);
    await chooseAction('التسويق', words.groupOf('تجديد المنيو'));
    await waitFor(() =>
      expect(writes()).toEqual([['project.regroup', { id: LOOSE, group_id: MARKETING }]]),
    );
    expect(await screen.findByText(words.regrouped)).toBeOnTheScreen();
    await pressUndo(words);
    await waitFor(() =>
      expect(writes().at(-1)).toEqual(['project.regroup', { id: LOOSE, group_id: null }]),
    );
  });

  test('a workspace without groups says so; one not here shows the registered state', async () => {
    await open(language, GROUPS_URL, { tables: { ...TABLES, project_groups: [] } });
    expect(screen.getByText(words.empty)).toBeOnTheScreen();
    await open(language, `/w/${OLD_SHOP}/groups`);
    expect(
      within(screen.getByTestId('empty-project-groups')).getByText(words.missing),
    ).toBeOnTheScreen();
  });
});
