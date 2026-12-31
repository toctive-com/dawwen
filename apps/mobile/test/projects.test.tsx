// SPDX-License-Identifier: AGPL-3.0-only
// A workspace's projects and a project's page (E4 F4.2, T4.2-07) in Arabic and English, on what the device has synced:
// groups that fold, status and progress, the "ليه؟" line, the items with their subtasks, the status changes with the
// done prompt, the move with its count (F4.2-AC3), and the layouts of a phone and a wide window. The grouping and the
// progress are tested in projects-model.test.ts.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions, type HostInstance, View } from 'react-native';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { items as stored, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

const KITCHEN = '01900000-0000-7000-8000-0000000000b1';
const STUDIO = '01900000-0000-7000-8000-0000000000b2';
const BRANCHES = '01900000-0000-7000-8000-0000000000c1';
const MARKETING = '01900000-0000-7000-8000-0000000000c2';
const OPENING = '01900000-0000-7000-8000-0000000000d1';
const ADS = '01900000-0000-7000-8000-0000000000d2';
const LOOSE = '01900000-0000-7000-8000-0000000000d3';
const OLD = '01900000-0000-7000-8000-0000000000d4';
const ELSEWHERE = '01900000-0000-7000-8000-0000000000d5';

const OLD_SHOP = '01900000-0000-7000-8000-0000000000b3';

const workspace = (
  id: string,
  name: string,
  color: string,
  icon: string,
  sort_key: string,
  archived_at: string | null = null,
) => ({
  id,
  name,
  name_alt: null,
  kind: 'business',
  color,
  icon,
  vocabulary: [],
  sort_key,
  archived_at,
});

const WORKSPACES = [
  workspace(KITCHEN, 'مطبخ تجريبي', 'orange', 'utensils', 'a1'),
  workspace(STUDIO, 'Example Studio', 'blue', 'palette', 'a2'),
  workspace(OLD_SHOP, 'ورشة قديمة', 'slate', 'hammer', 'a3', '2026-12-01T10:00:00.000Z'),
];

const GROUPS = [
  { id: MARKETING, workspace_id: KITCHEN, name: 'التسويق', sort_key: 'b' },
  { id: BRANCHES, workspace_id: KITCHEN, name: 'الفروع', sort_key: 'a' },
];

const project = (
  id: string,
  name: string,
  fields: Partial<{ group_id: string | null; status: string; goal_id: string | null }> = {},
) => ({
  id,
  workspace_id: KITCHEN,
  group_id: null,
  goal_id: null,
  name,
  status: 'active',
  sort_key: name,
  ...fields,
});

const PROJECTS = [
  project(OPENING, 'افتتاح فرع التجمع', {
    group_id: BRANCHES,
    goal_id: '01900000-0000-7000-8000-0000000000e1',
  }),
  project(ADS, 'Ramadan ads', { group_id: MARKETING, status: 'paused' }),
  project(LOOSE, 'تجديد المنيو'),
  project(OLD, 'فرع قديم', { status: 'archived' }),
  { ...project(ELSEWHERE, 'Studio site'), workspace_id: STUDIO },
];

const item = (
  id: string,
  title: string,
  fields: Partial<{
    project_id: string | null;
    parent_item_id: string | null;
    status: string | null;
    type: string;
    priority: number | null;
  }> = {},
) => ({
  id,
  workspace_id: KITCHEN,
  project_id: OPENING,
  parent_item_id: null,
  type: 'task',
  title,
  status: 'todo',
  priority: null,
  sort_key: id,
  ...fields,
});

const ITEMS = [
  item('i-lease', 'إمضاء عقد الإيجار', { status: 'done' }),
  item('i-staff', 'تعيين طاقم الفرع', { priority: 1 }),
  item('i-chef', 'مقابلة الشيف', { parent_item_id: 'i-staff', status: 'done' }),
  item('i-waiters', 'Hire waiters', { parent_item_id: 'i-staff' }),
  item('i-sign', 'اليافطة', { status: 'cancelled' }),
  item('i-ads-1', 'تصوير الإعلان', { project_id: ADS }),
];

const TABLES = {
  workspaces: WORKSPACES,
  project_groups: GROUPS,
  projects: PROJECTS,
  items: ITEMS,
};

const WORDS = {
  'ar-EG': {
    direction: 'rtl',
    projects: 'المشاريع',
    count: { 3: '3 مشاريع', 4: '4 مشاريع' },
    noGroup: 'من غير مجموعة',
    active: 'نشط',
    paused: 'متوقف مؤقتاً',
    openingSubtitle: 'نشط · 1 من 2',
    adsSubtitle: 'متوقف مؤقتاً · 0 من 1',
    looseSubtitle: 'نشط · مفيش مهام لسه',
    showArchived: 'عرض المؤرشف (1)',
    hideArchived: 'إخفاء المؤرشف',
    empty: 'لسه مفيش مشاريع في الشغل ده. المشاريع اللي بتتعمل بتظهر هنا.',
    workspaceMissing: 'الشغل ده مش موجود.',
    projectMissing: 'المشروع ده مش موجود.',
    back: 'رجوع',
    progress: '1 من 2',
    why: 'ليه؟',
    goalLinked: 'مربوط بهدف.',
    noGoal: 'مش مربوط بهدف لسه.',
    open: 'المفتوح',
    closed: 'اللي اتقفل',
    staffSubtitle: '1/2 مهام فرعية',
    itemsEmpty: 'مفيش حاجات في المشروع ده لسه.',
    actions: 'إجراءات المشروع',
    pause: 'إيقاف مؤقت',
    resume: 'استئناف',
    done: 'إنهاء المشروع',
    move: 'نقل لشغل تاني',
    donePrompt: 'فيه حاجتين لسه مفتوحين — أقفلهم ولا أنقلهم؟',
    moveTitle: 'نقل «افتتاح فرع التجمع» لـ«Example Studio»',
    moveCount: '12 حاجة هتتنقل',
    moveOk: 'نقل',
    failed: 'التغيير ماتمّش، ومفيش حاجة اتغيّرت.',
    choose: 'المشروع اللي يتختار من القائمة بيظهر هنا.',
  },
  'en-US': {
    direction: 'ltr',
    projects: 'Projects',
    count: { 3: '3 projects', 4: '4 projects' },
    noGroup: 'No group',
    active: 'Active',
    paused: 'Paused',
    openingSubtitle: 'Active · 1 of 2',
    adsSubtitle: 'Paused · 0 of 1',
    looseSubtitle: 'Active · No tasks yet',
    showArchived: 'Show archived (1)',
    hideArchived: 'Hide archived',
    empty: 'No projects in this workspace yet. New projects show up here.',
    workspaceMissing: 'This workspace is not here.',
    projectMissing: 'This project is not here.',
    back: 'Back',
    progress: '1 of 2',
    why: 'Why?',
    goalLinked: 'Linked to a goal.',
    noGoal: 'Not linked to a goal yet.',
    open: 'Open',
    closed: 'Closed',
    staffSubtitle: '1/2 subtasks',
    itemsEmpty: 'Nothing in this project yet.',
    actions: 'Project actions',
    pause: 'Pause',
    resume: 'Resume',
    done: 'Mark as done',
    move: 'Move to another workspace',
    donePrompt: '2 items are still open — close them or move them?',
    moveTitle: 'Move “افتتاح فرع التجمع” to “Example Studio”',
    moveCount: '12 items will move',
    moveOk: 'Move',
    failed: 'The change did not go through; nothing changed.',
    choose: 'The project chosen in the list shows here.',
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

const shownProjects = (): string[] =>
  within(screen.getByTestId('project-list'))
    .queryAllByTestId(/^project-[0-9a-f-]{36}$/)
    .map((row) => (row.props as { testID: string }).testID.replace('project-', ''));
const direction = () => /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1];
const writes = () =>
  jest
    .mocked(fake.client.write)
    .mock.calls.map(([command, args]) => [command.name, args] as [string, unknown]);

/** Jest has no layout: a menu asks where its button is. */
function measureMenus() {
  const native = View.prototype as Pick<HostInstance, 'measureInWindow'>;
  return jest.spyOn(native, 'measureInWindow').mockImplementation((answer) => {
    answer(300, 100, 48, 48);
  });
}

async function chooseAction(name: string, actions: string) {
  const measure = measureMenus();
  try {
    await fireEvent.press(screen.getByRole('button', { name: actions }));
    await fireEvent.press(await screen.findByRole('menuitem', { name }));
  } finally {
    measure.mockRestore();
  }
}

const WINDOW = Dimensions.get('window');
const resize = (width: number) =>
  act(() => {
    const window = { ...WINDOW, width };
    Dimensions.set({ window, screen: window });
  });
const phoneWidth = () => resize(390);
afterEach(() => resize(WINDOW.width));

beforeEach(() => {
  stored.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test("a workspace's page lists its projects in their groups, then those of no group, with status and progress", async () => {
    await open(language, `/w/${KITCHEN}`);
    expect(screen.getByRole('heading', { name: 'مطبخ تجريبي' })).toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: words.projects })).toBeOnTheScreen();
    expect(shownProjects()).toEqual([OPENING, ADS, LOOSE]);
    const groups = screen
      .getAllByTestId(/^group-[^-]+(-[0-9a-f]+)*$/)
      .map((group) => (group.props as { testID: string }).testID);
    expect(groups).toEqual([`group-${BRANCHES}`, `group-${MARKETING}`, 'group-none']);
    expect(within(screen.getByTestId('group-none')).getByText(words.noGroup)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`project-${OPENING}`)).getByText(words.openingSubtitle),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`project-${ADS}`)).getByText(words.adsSubtitle),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`project-${LOOSE}`)).getByText(words.looseSubtitle),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('project-count')).toHaveTextContent(words.count[3]);
    // Another workspace's project is not here.
    expect(screen.queryByTestId(`project-${ELSEWHERE}`)).toBeNull();
    expect(direction()).toBe(words.direction);
  });

  test('a workspace on the Workspaces tab opens its page, and Back returns to the tab', async () => {
    await phoneWidth();
    await open(language, '/w');
    await fireEvent.press(
      within(screen.getByTestId(`workspace-${KITCHEN}`)).getByText('مطبخ تجريبي'),
    );
    expect(screen).toHavePathname(`/w/${KITCHEN}`);
    expect(shownProjects()).toEqual([OPENING, ADS, LOOSE]);
    await fireEvent.press(
      within(screen.getByTestId('screen-workspace')).getByRole('button', { name: words.back }),
    );
    expect(screen).toHavePathname('/w');
  });

  test('a group folds away and opens again, and says which it is', async () => {
    await open(language, `/w/${KITCHEN}`);
    const toggle = within(screen.getByTestId(`group-${BRANCHES}-toggle`)).getByRole('button');
    expect(toggle).toBeExpanded();
    await fireEvent.press(toggle);
    expect(toggle).toBeCollapsed();
    expect(shownProjects()).toEqual([ADS, LOOSE]);
    await fireEvent.press(toggle);
    expect(shownProjects()).toEqual([OPENING, ADS, LOOSE]);
  });

  test('archived projects show on request', async () => {
    await open(language, `/w/${KITCHEN}`);
    expect(shownProjects()).not.toContain(OLD);
    await fireEvent.press(screen.getByRole('button', { name: words.showArchived }));
    expect(shownProjects()).toContain(OLD);
    expect(screen.getByTestId('project-count')).toHaveTextContent(words.count[4]);
    await fireEvent.press(screen.getByRole('button', { name: words.hideArchived }));
    expect(shownProjects()).not.toContain(OLD);
  });

  test('a workspace without projects says so; a link to one not here shows the registered state', async () => {
    await open(language, `/w/${STUDIO}`, { tables: { ...TABLES, projects: [] } });
    expect(screen.getByText(words.empty)).toBeOnTheScreen();
    await open(language, '/w/01900000-0000-7000-8000-0000000000ff');
    expect(
      within(screen.getByTestId('empty-workspace')).getByText(words.workspaceMissing),
    ).toBeOnTheScreen();
    // An archived workspace has no page either.
    await open(language, `/w/${OLD_SHOP}`);
    expect(
      within(screen.getByTestId('empty-workspace')).getByText(words.workspaceMissing),
    ).toBeOnTheScreen();
  });

  test('on a phone a row opens the project, and Back returns to the list of its workspace', async () => {
    await phoneWidth();
    await open(language, `/w/${KITCHEN}`);
    await fireEvent.press(within(screen.getByTestId(`project-${OPENING}`)).getByRole('button'));
    expect(screen).toHavePathname(`/p/${OPENING}`);
    expect(screen.getByRole('heading', { name: 'افتتاح فرع التجمع' })).toBeOnTheScreen();
    const page = screen.getByTestId('screen-project');
    await fireEvent.press(within(page).getByRole('button', { name: words.back }));
    expect(screen).toHavePathname(`/w/${KITCHEN}`);
    expect(shownProjects()).toEqual([OPENING, ADS, LOOSE]);
  });

  test('the project page has status, progress, the "ليه؟" line, and its items with their subtasks', async () => {
    await open(language, `/p/${OPENING}`);
    const header = screen.getByTestId('project-header');
    expect(within(header).getByText(words.active)).toBeOnTheScreen();
    expect(within(header).getByText('مطبخ تجريبي')).toBeOnTheScreen();
    // Done / (total − cancelled), of the items that are not subtasks.
    expect(screen.getByTestId('project-progress')).toHaveTextContent(words.progress);
    const why = screen.getByTestId('project-why');
    expect(within(why).getByText(words.why)).toBeOnTheScreen();
    expect(within(why).getByText(words.goalLinked)).toBeOnTheScreen();

    expect(screen.getByRole('heading', { name: words.open })).toBeOnTheScreen();
    const open_ = screen.getByTestId('project-items-open');
    const order = within(open_)
      .getAllByTestId(/^item-/)
      .map((row) => (row.props as { testID: string }).testID);
    expect(order).toEqual(['item-i-staff', 'item-i-chef', 'item-i-waiters']);
    expect(
      within(screen.getByTestId('item-i-staff')).getByText(words.staffSubtitle),
    ).toBeOnTheScreen();
    expect(within(open_).getByText('Hire waiters')).toBeOnTheScreen();
    // The closed ones are folded until asked for.
    expect(screen.queryByTestId('project-items-closed')).toBeNull();
    await fireEvent.press(
      within(screen.getByTestId('project-items-closed-toggle')).getByRole('button'),
    );
    expect(
      within(screen.getByTestId('project-items-closed')).getByText('إمضاء عقد الإيجار'),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('project-items-closed')).getByText('اليافطة'),
    ).toBeOnTheScreen();
  });

  test('an item row opens the item screen, a subtask too (T4.2-08)', async () => {
    await open(language, `/p/${OPENING}`);
    await fireEvent.press(screen.getByText('Hire waiters'));
    expect(screen).toHavePathname('/i/i-waiters');
  });

  test('a project without a goal or items says so', async () => {
    await open(language, `/p/${LOOSE}`);
    expect(within(screen.getByTestId('project-why')).getByText(words.noGoal)).toBeOnTheScreen();
    expect(screen.getByText(words.itemsEmpty)).toBeOnTheScreen();
  });

  test('pausing and resuming are status commands', async () => {
    await open(language, `/p/${LOOSE}`);
    await chooseAction(words.pause, words.actions);
    await waitFor(() =>
      expect(writes()).toEqual([['project.setStatus', { id: LOOSE, status: 'paused' }]]),
    );
    await open(language, `/p/${ADS}`);
    await chooseAction(words.resume, words.actions);
    await waitFor(() =>
      expect(writes()).toEqual([['project.setStatus', { id: ADS, status: 'active' }]]),
    );
  });

  test('done with open items asks first: closing them closes the subtasks first, then the project', async () => {
    await open(language, `/p/${OPENING}`);
    await chooseAction(words.done, words.actions);
    // Two open: the parent and its open subtask; the done and cancelled ones do not count.
    expect(await screen.findByText(words.donePrompt)).toBeOnTheScreen();
    expect(writes()).toEqual([]);
    await fireEvent.press(screen.getByTestId('done-close'));
    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes()).toEqual([
      ['items.complete', { id: 'i-waiters' }],
      ['items.complete', { id: 'i-staff' }],
      ['project.setStatus', { id: OPENING, status: 'done' }],
    ]);
  });

  test('done with open items can take them out of the project instead', async () => {
    await open(language, `/p/${OPENING}`);
    await chooseAction(words.done, words.actions);
    await fireEvent.press(await screen.findByTestId('done-move'));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()).toEqual([
      ['project.removeItems', { id: OPENING, item_ids: ['i-staff', 'i-waiters'] }],
      ['project.setStatus', { id: OPENING, status: 'done' }],
    ]);
  });

  test('a project with nothing open is done at once', async () => {
    await open(language, `/p/${LOOSE}`);
    await chooseAction(words.done, words.actions);
    await waitFor(() =>
      expect(writes()).toEqual([['project.setStatus', { id: LOOSE, status: 'done' }]]),
    );
  });

  test('[F4.2-AC3] a move to another workspace shows how many items go with it, then moves them in one command', async () => {
    const twelve = Array.from({ length: 12 }, (_, n) =>
      item(`i-${String(n)}`, `مهمة ${String(n)}`),
    );
    await open(language, `/p/${OPENING}`, { tables: { ...TABLES, items: twelve } });
    await chooseAction(words.move, words.actions);
    const studio = await screen.findByTestId(`move-to-${STUDIO}`);
    // Only a live workspace takes the project.
    expect(screen.queryByTestId(`move-to-${OLD_SHOP}`)).toBeNull();
    await fireEvent.press(within(studio).getByRole('button'));
    expect(screen.getByText(words.moveTitle)).toBeOnTheScreen();
    expect(screen.getByText(words.moveCount)).toBeOnTheScreen();
    expect(writes()).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: words.moveOk }));
    await waitFor(() =>
      expect(writes()).toEqual([['project.move', { id: OPENING, workspace_id: STUDIO }]]),
    );
  });

  test('a refused change says so', async () => {
    await open(language, `/p/${LOOSE}`);
    jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('E_STATUS_TRANSITION'));
    await chooseAction(words.pause, words.actions);
    expect(await screen.findByText(words.failed)).toBeOnTheScreen();
  });

  test('a link to a project not on this device shows the registered state', async () => {
    await open(language, '/p/01900000-0000-7000-8000-0000000000ff');
    expect(
      within(screen.getByTestId('empty-project')).getByText(words.projectMissing),
    ).toBeOnTheScreen();
  });

  test('a project of an archived or missing workspace is not here, like the workspace', async () => {
    const shut = '01900000-0000-7000-8000-0000000000c9';
    const lost = '01900000-0000-7000-8000-0000000000ca';
    const tables = {
      ...TABLES,
      projects: [
        ...PROJECTS,
        { ...project(shut, 'مشروع في ورشة قديمة'), workspace_id: OLD_SHOP },
        { ...project(lost, 'Lost project'), workspace_id: '01900000-0000-7000-8000-0000000000fe' },
      ],
    };
    for (const id of [shut, lost]) {
      await open(language, `/p/${id}`, { tables });
      expect(
        within(screen.getByTestId('empty-project')).getByText(words.projectMissing),
      ).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: words.actions })).toBeNull();
    }
  });
});

test('while the first sync runs, the list and the page load instead of saying nothing is there', async () => {
  await open('en-US', `/w/${KITCHEN}`, { tables: {}, sync: { ...SYNCED, hasSynced: false } });
  expect(screen.getByTestId('projects-loading')).toBeOnTheScreen();
  expect(screen.queryByTestId('empty-workspace')).toBeNull();
  await act(() => fake.set({ tables: TABLES }));
  expect(shownProjects()).toEqual([OPENING, ADS, LOOSE]);

  await open('en-US', `/p/${OPENING}`, { tables: {}, sync: { ...SYNCED, hasSynced: false } });
  expect(screen.getByTestId('project-loading')).toBeOnTheScreen();
  expect(screen.queryByTestId('empty-project')).toBeNull();
});

describe('layouts', () => {
  test('on a phone one shows at a time: the list, or the project with Back', async () => {
    await resize(390);
    await open('ar-EG', `/p/${OPENING}`);
    // The list stays there, hidden, so it keeps its state for Back.
    expect(screen.getByTestId('list', { includeHiddenElements: true })).toHaveStyle({
      display: 'none',
    });
    expect(screen.getByTestId('detail')).not.toHaveStyle({ display: 'none' });
    expect(screen.queryByTestId('project-list')).toBeNull();
    expect(
      within(screen.getByTestId('screen-project')).getByRole('button', { name: 'رجوع' }),
    ).toBeOnTheScreen();
  });

  test.each([700, 1280])(
    'at %i px the list of its workspace stays beside the project, which is marked in it',
    async (width) => {
      await resize(width);
      await open('en-US', `/p/${OPENING}`);
      expect(screen.getByTestId('list')).not.toHaveStyle({ display: 'none' });
      expect(shownProjects()).toEqual([OPENING, ADS, LOOSE]);
      expect(screen.getByRole('heading', { name: 'افتتاح فرع التجمع' })).toBeOnTheScreen();
      // Beside the list there is nothing to go back to.
      expect(
        within(screen.getByTestId('screen-project')).queryByRole('button', { name: 'Back' }),
      ).toBeNull();
      // Choosing another one replaces it, so Back still leads to the list.
      await fireEvent.press(within(screen.getByTestId(`project-${LOOSE}`)).getByRole('button'));
      expect(screen).toHavePathname(`/p/${LOOSE}`);
      expect(screen.getByRole('heading', { name: 'تجديد المنيو' })).toBeOnTheScreen();
      if (width >= 1024) expect(screen.getByTestId('sidebar')).toBeOnTheScreen();
    },
  );

  test('a wide workspace page has the list and room for the chosen project', async () => {
    await resize(1280);
    await open('en-US', `/w/${KITCHEN}`);
    expect(screen.getByText(WORDS['en-US'].choose)).toBeOnTheScreen();
  });
});
