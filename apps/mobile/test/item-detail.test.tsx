// SPDX-License-Identifier: AGPL-3.0-only
// The item screen (E4 F4.2 Behavior 8, T4.2-08) in Arabic and English, on what the device has synced: its container at
// each width, the header with complete and reopen, the chips and their quick menus, the deleted and missing states, and
// the rows of a list that open it. The decisions are tested on rows alone in item-model.test.ts.
import {
  applyTag,
  completeTask,
  removeTag,
  reopenTask,
  setParent,
  setPriority,
  setStatus,
} from '@dawwen/core';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions, type HostInstance, View } from 'react-native';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { MISSING_GRACE_MS } from '../src/items/item-model';
import { startSync } from '../src/sync/start';
import { items as stored, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

const KITCHEN = 'w-kitchen';
const STUDIO = 'w-studio';
const TASK = 'i-task';
const DONE = 'i-done';
const NOTE = 'i-note';
const SUB = 'i-sub';
const GONE = 'i-gone';
const HASSAN = '01900000-0000-7000-8000-0000000000a1';

const item = (id: string, fields: Record<string, unknown>) => ({
  id,
  workspace_id: KITCHEN,
  project_id: null,
  parent_item_id: null,
  type: 'task',
  title: id,
  status: 'todo',
  priority: null,
  completed_at: null,
  deleted_at: null,
  due_date: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...fields,
});

const ITEMS = [
  item(TASK, { title: 'اطلب offer من المورد', project_id: 'p-branch', priority: 2 }),
  item(DONE, { title: 'جرد الشهر اللي فات', status: 'done', completed_at: '2026-12-30T08:00:00Z' }),
  item(NOTE, { title: 'فكرة للمنيو', type: 'note', status: null }),
  item(SUB, { title: 'Call the supplier', parent_item_id: TASK }),
  item(GONE, { title: 'حاجة اتمسحت', deleted_at: '2026-12-30T08:00:00Z' }),
];

const TABLES = {
  items: ITEMS,
  workspaces: [
    { id: KITCHEN, name: 'مطبخ تجريبي', kind: 'business', color: 'orange', icon: 'utensils' },
    { id: STUDIO, name: 'Example Studio', kind: 'business', color: 'blue', icon: 'palette' },
  ],
  projects: [{ id: 'p-branch', name: 'افتتاح فرع التجمع', deleted_at: null }],
  tags: [
    { id: 't-suppliers', name: 'موردين', workspace_id: null },
    { id: 't-tax', name: 'ضرايب', workspace_id: KITCHEN },
    { id: 't-design', name: 'design', workspace_id: STUDIO },
  ],
  item_tags: [{ id: 'link-1', item_id: TASK, tag_id: 't-suppliers' }],
  people: [
    {
      id: HASSAN,
      display_name: 'حسن المخزن',
      name_alt: null,
      relationship: 'staff',
      notes: null,
      last_interaction_at: null,
    },
  ],
  item_people: [{ item_id: TASK, person_id: HASSAN, role: 'waiting_on' }],
};

const WORDS = {
  'ar-EG': {
    details: 'التفاصيل',
    close: 'إغلاق',
    todo: 'للتنفيذ',
    inProgress: 'قيد التنفيذ',
    done: 'مكتملة',
    high: 'مهم',
    urgent: 'عاجل جداً',
    noPriority: 'بدون أولوية',
    project: 'افتتاح فرع التجمع',
    noProject: 'بدون مشروع',
    noTags: 'بدون وسوم',
    task: 'مهمة',
    note: 'ملاحظة',
    complete: 'إكمال «اطلب offer من المورد»',
    reopen: 'إعادة فتح «جرد الشهر اللي فات»',
    doneAt: /^اتقفلت /,
    under: 'تحت: اطلب offer من المورد',
    deleted: 'اتمسحت',
    missing: 'الحاجة دي مش موجودة.',
    offline: 'مفيش نت. التعديلات محفوظة على الجهاز وهتتزامن بعدين.',
    menuComplete: 'إكمال',
  },
  'en-US': {
    details: 'Details',
    close: 'Close',
    todo: 'To do',
    inProgress: 'In progress',
    done: 'Done',
    high: 'High',
    urgent: 'Urgent',
    noPriority: 'No priority',
    project: 'افتتاح فرع التجمع',
    noProject: 'No project',
    noTags: 'No tags',
    task: 'Task',
    note: 'Note',
    complete: 'Complete “اطلب offer من المورد”',
    reopen: 'Reopen “جرد الشهر اللي فات”',
    doneAt: /^Done /,
    under: 'Under: اطلب offer من المورد',
    deleted: 'Deleted',
    missing: 'This item is not here.',
    offline: 'Offline. Changes are kept on this device and sync later.',
    menuComplete: 'Complete',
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

async function open(language: Language, initialUrl: string, state: Partial<FakeState> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient({ sync: SYNCED, tables: TABLES, ...state });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

/** The command and the arguments of the last write. */
const lastWrite = () => {
  const calls = jest.mocked(fake.client.write).mock.calls;
  const [command, args] = calls[calls.length - 1] ?? [];
  return { name: (command as { name: string } | undefined)?.name, args };
};

/** Chooses an entry of the menu that a chip or a row opened, as a finger does; the action runs once it has closed. */
async function choose(testID: string) {
  await fireEvent.press(screen.getByTestId(testID));
  await act(() => jest.advanceTimersByTimeAsync(700));
}

beforeEach(() => {
  stored.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  // Jest has no layout, so nothing answers where a chip is: a place on the screen for each.
  jest
    .spyOn(View.prototype as Pick<HostInstance, 'measureInWindow'>, 'measureInWindow')
    .mockImplementation((answer) => {
      answer(40, 300, 120, 48);
    });
});
afterEach(async () => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  await resize(before.width);
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('[F4.2-AC7] a cold link opens the item as a full-height sheet over Today on a phone', async () => {
    await resize(390);
    await open(language, `/i/${TASK}`);
    expect(screen).toHavePathname(`/i/${TASK}`);
    expect(screen.getByTestId('item-sheet')).toBeOnTheScreen();
    // The handle is for the finger that drags; ✕ and Back close it for a screen reader.
    expect(screen.queryByTestId('item-handle')).toBeNull();
    expect(screen.getByTestId('item-handle', { includeHiddenElements: true })).toBeTruthy();
    // Today is the screen behind it.
    expect(screen.getByTestId('screen-today', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('item-title')).toHaveTextContent('اطلب offer من المورد');
    expect(screen.getByTestId('item-type')).toHaveTextContent(words.task);
  });

  test.each([
    [1280, 'item-panel'],
    [900, 'item-overlay'],
    [600, 'item-overlay'],
    [599, 'item-sheet'],
  ])('[F4.2-AC7] at %i px the container is %s', async (width, container) => {
    await resize(width);
    await open(language, `/i/${TASK}`);
    expect(screen.getByTestId(container)).toBeOnTheScreen();
    for (const other of ['item-panel', 'item-overlay', 'item-sheet'].filter(
      (c) => c !== container,
    )) {
      expect(screen.queryByTestId(other)).toBeNull();
    }
  });

  test('[F4.2-AC7] the sections come in the order of the table: header, then chips', async () => {
    await open(language, `/i/${TASK}`);
    const sections = within(screen.getByTestId('item-detail'))
      .getAllByTestId(/^item-section-/)
      .map((section) => (section.props as { testID: string }).testID);
    expect(sections).toEqual(['item-section-header', 'item-section-chips']);
  });

  test('[F4.2-AC10] the header checkbox completes an open task', async () => {
    await open(language, `/i/${TASK}`);
    const checkbox = screen.getByRole('checkbox', { name: words.complete });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByTestId('item-status')).toHaveTextContent(words.todo);
    await fireEvent.press(checkbox);
    expect(lastWrite()).toEqual({ name: completeTask.name, args: { id: TASK } });
  });

  test('[F4.2-AC10] a done task is struck through, says when it was done, and its checkbox reopens it', async () => {
    await open(language, `/i/${DONE}`);
    const checkbox = screen.getByRole('checkbox', { name: words.reopen });
    expect(checkbox).toBeChecked();
    expect(screen.getByTestId('item-title')).toHaveStyle({ textDecorationLine: 'line-through' });
    expect(screen.getByTestId('item-done-at')).toHaveTextContent(words.doneAt);
    await fireEvent.press(checkbox);
    expect(lastWrite()).toEqual({ name: reopenTask.name, args: { id: DONE } });
  });

  test('a note has no checkbox and no status chip, but a priority and its project', async () => {
    await open(language, `/i/${NOTE}`);
    expect(screen.queryByTestId('item-checkbox')).toBeNull();
    expect(screen.getByTestId('item-type')).toHaveTextContent(words.note);
    const chips = screen.getByTestId('item-chips');
    expect(within(chips).queryByTestId('chip-status')).toBeNull();
    expect(within(chips).getByTestId('chip-priority')).toHaveTextContent(words.noPriority);
    expect(within(chips).getByTestId('chip-project')).toHaveTextContent(words.noProject);
    expect(within(chips).getByTestId('chip-tags')).toHaveTextContent(words.noTags);
    expect(within(chips).queryByTestId('chip-parent')).toBeNull();
  });

  test('[F4.2-AC6] the chips show status, priority, project and tags with their labels', async () => {
    await open(language, `/i/${TASK}`);
    const chips = screen.getByTestId('item-chips');
    expect(within(chips).getByTestId('chip-status')).toHaveTextContent(words.todo);
    expect(within(chips).getByTestId('chip-priority')).toHaveTextContent(words.high);
    expect(within(chips).getByTestId('chip-project')).toHaveTextContent(words.project);
    expect(within(chips).getByTestId('chip-tags')).toHaveTextContent('موردين');
  });

  test('the status chip offers the statuses the machine allows and sets the chosen one', async () => {
    await open(language, `/i/${TASK}`);
    await fireEvent.press(screen.getByTestId('chip-status'));
    const menu = screen.getByTestId('menu-status');
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(7);
    expect(within(menu).getByRole('menuitem', { name: words.todo }).props).toMatchObject({
      accessibilityState: { checked: true },
    });
    await choose('menu-status-in_progress');
    expect(lastWrite()).toEqual({
      name: setStatus.name,
      args: { id: TASK, status: 'in_progress' },
    });
  });

  test('choosing the status the item has already writes nothing', async () => {
    await open(language, `/i/${TASK}`);
    await fireEvent.press(screen.getByTestId('chip-status'));
    await choose('menu-status-todo');
    expect(fake.client.write).not.toHaveBeenCalled();
  });

  test('the priority chip sets 1 to 4 or none', async () => {
    await open(language, `/i/${TASK}`);
    await fireEvent.press(screen.getByTestId('chip-priority'));
    await choose('menu-priority-1');
    expect(lastWrite()).toEqual({ name: setPriority.name, args: { id: TASK, priority: 1 } });
    await fireEvent.press(screen.getByTestId('chip-priority'));
    await choose('menu-priority-null');
    expect(lastWrite()).toEqual({ name: setPriority.name, args: { id: TASK, priority: null } });
  });

  test('the tags menu offers the tags of the workspace and the tenant, and toggles them', async () => {
    await open(language, `/i/${TASK}`);
    await fireEvent.press(screen.getByTestId('chip-tags'));
    const menu = screen.getByTestId('menu-tags');
    // The tag of another workspace cannot go on this item (Behavior 5).
    expect(within(menu).queryByText('design')).toBeNull();
    expect(screen.getByTestId('menu-tag-t-suppliers').props).toMatchObject({
      accessibilityState: { checked: true },
    });
    await choose('menu-tag-t-tax');
    expect(lastWrite()).toEqual({
      name: applyTag.name,
      args: { item_id: TASK, tag_id: 't-tax' },
    });
    await fireEvent.press(screen.getByTestId('chip-tags'));
    await choose('menu-tag-t-suppliers');
    expect(lastWrite()).toEqual({ name: removeTag.name, args: { link_id: 'link-1' } });
  });

  test('a subtask names its parent; the menu opens the parent or moves it to the top level', async () => {
    await open(language, `/i/${SUB}`);
    expect(screen.getByTestId('chip-parent')).toHaveTextContent(words.under);
    await fireEvent.press(screen.getByTestId('chip-parent'));
    await choose('menu-parent-top');
    expect(lastWrite()).toEqual({
      name: setParent.name,
      args: { id: SUB, parent_item_id: null },
    });
    await fireEvent.press(screen.getByTestId('chip-parent'));
    await choose('menu-parent-open');
    expect(screen).toHavePathname(`/i/${TASK}`);
  });

  test('a refused command changes nothing and says so', async () => {
    await open(language, `/i/${TASK}`);
    jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('E_STATUS_TRANSITION'));
    await fireEvent.press(screen.getByTestId('item-checkbox'));
    await waitFor(() =>
      expect(
        screen.getByText(
          language === 'ar-EG' ? 'محصلش. جرّب تاني.' : 'That did not work. Try again.',
        ),
      ).toBeOnTheScreen(),
    );
  });

  test('a deleted item says "اتمسحت", strikes its title and takes no command', async () => {
    await open(language, `/i/${GONE}`);
    expect(screen.getByTestId('item-deleted')).toHaveTextContent(words.deleted);
    expect(screen.getByTestId('item-title')).toHaveStyle({ textDecorationLine: 'line-through' });
    expect(screen.queryByTestId('item-checkbox')).toBeNull();
    expect(screen.queryByTestId('item-chips')).toBeNull();
  });

  test('a link to an item this device does not have waits for sync, then shows the "not here" state', async () => {
    await open(language, '/i/i-unknown');
    // It may have been made a moment ago on another device, and still be on its way.
    expect(screen.getByTestId('item-loading')).toBeOnTheScreen();
    await act(() => jest.advanceTimersByTimeAsync(MISSING_GRACE_MS));
    expect(within(screen.getByTestId('empty-item')).getByText(words.missing)).toBeOnTheScreen();
    expect(screen.queryByTestId('item-offline')).toBeNull();
  });

  test('a download that ends after the link opened, without the item, says at once that it is not here', async () => {
    await open(language, '/i/i-unknown', { sync: { ...SYNCED, downloading: true } });
    expect(screen.getByTestId('item-loading')).toBeOnTheScreen();
    await act(() => {
      fake.set({ sync: { ...SYNCED, lastSyncedAt: new Date(Date.now() + 1).toISOString() } });
    });
    expect(screen.getByTestId('empty-item')).toBeOnTheScreen();
  });

  test('an item made on another device a moment ago opens when it arrives', async () => {
    await open(language, '/i/i-new');
    expect(screen.getByTestId('item-loading')).toBeOnTheScreen();
    await act(() => {
      fake.set({ tables: { items: [...TABLES.items, { ...TABLES.items[0]!, id: 'i-new' }] } });
    });
    expect(screen.getByTestId('item-title')).toBeOnTheScreen();
    expect(screen.queryByTestId('empty-item')).toBeNull();
  });

  test('offline, a missing item is "not here" at once, with the reason it may be', async () => {
    await open(language, '/i/i-unknown', {
      sync: { ...SYNCED, connected: false, hasSynced: false },
    });
    expect(screen.getByTestId('empty-item')).toBeOnTheScreen();
    expect(screen.getByTestId('item-offline')).toHaveTextContent(words.offline);
  });

  test('connecting again after a failure is offline too: "not here" at once, and a later connection keeps it', async () => {
    // The sync indicator says "Offline" then (connecting, the last attempt failed): nothing is on its way soon.
    await open(language, '/i/i-unknown', {
      sync: { ...SYNCED, connected: false, connecting: true, downloadFailed: true },
    });
    expect(screen.getByTestId('empty-item')).toBeOnTheScreen();
    expect(screen.getByTestId('item-offline')).toHaveTextContent(words.offline);
    // The connection comes back: the answer stays, it does not turn into loading again.
    await act(() => {
      fake.set({ sync: { ...SYNCED, downloading: true } });
    });
    expect(screen.getByTestId('empty-item')).toBeOnTheScreen();
    expect(screen.queryByTestId('item-loading')).toBeNull();
    // And the item, if it comes, replaces it.
    await act(() => {
      fake.set({ tables: { items: [...TABLES.items, { ...TABLES.items[0]!, id: 'i-unknown' }] } });
    });
    expect(screen.getByTestId('item-title')).toBeOnTheScreen();
  });

  test('offline, the header says that changes wait on the device', async () => {
    await open(language, `/i/${TASK}`, { sync: { ...SYNCED, connected: false } });
    expect(screen.getByTestId('item-offline')).toHaveTextContent(words.offline);
  });

  test('✕ closes a cold link to Today', async () => {
    await resize(390);
    await open(language, `/i/${TASK}`);
    await fireEvent.press(screen.getByRole('button', { name: words.close }));
    expect(screen).toHavePathname('/today');
  });

  test('[F4.2-AC7] a row of a list opens the item over it, and closing returns to the list', async () => {
    await open(language, `/people/${HASSAN}`);
    const row = within(screen.getByTestId('section-waiting')).getByTestId(`item-${TASK}`);
    await fireEvent.press(within(row).getByRole('button', { name: /اطلب offer من المورد/ }));
    expect(screen).toHavePathname(`/i/${TASK}`);
    // The list stays mounted behind the sheet, so it keeps its place.
    expect(screen.getByTestId('person-page', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('item-close'));
    expect(screen).toHavePathname(`/people/${HASSAN}`);
  });

  test('a long press on a row opens its menu: complete, status and priority', async () => {
    await open(language, `/people/${HASSAN}`);
    const row = within(screen.getByTestId('section-waiting')).getByTestId(`item-${TASK}`);
    await fireEvent(
      within(row).getByRole('button', { name: /اطلب offer من المورد/ }),
      'longPress',
      {
        nativeEvent: { pageX: 40, pageY: 200 },
      },
    );
    const menu = screen.getByTestId('item-row-menu');
    expect(within(menu).getByRole('menuitem', { name: words.menuComplete })).toBeOnTheScreen();
    expect(within(menu).getByRole('menuitem', { name: words.inProgress })).toBeOnTheScreen();
    expect(within(menu).getByRole('menuitem', { name: words.urgent })).toBeOnTheScreen();
    await choose('menu-complete');
    expect(lastWrite()).toEqual({ name: completeTask.name, args: { id: TASK } });
  });

  test('a row chip opens its own quick menu', async () => {
    await open(language, `/people/${HASSAN}`);
    const chips = screen.getByTestId(`row-chips-${TASK}`);
    await fireEvent.press(within(chips).getByTestId('chip-status'));
    await choose('menu-status-waiting');
    expect(lastWrite()).toEqual({ name: setStatus.name, args: { id: TASK, status: 'waiting' } });
  });
});
