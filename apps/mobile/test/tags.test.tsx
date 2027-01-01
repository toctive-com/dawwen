// SPDX-License-Identifier: AGPL-3.0-only
// The tag manager (E4 F4.2 Behavior 5, T4.2-09) in Arabic and English, on what the device has synced: the tags in their
// scopes with their counts, a rename (and a taken name, which offers the merge), a merge with its preview first and its
// undo (F4.2-AC5), and a delete with its undo. What it shows and plans is tested in tags-model.test.ts.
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
const SUPPLIERS = '01900000-0000-7000-8000-0000000000f1';
const THE_SUPPLIERS = '01900000-0000-7000-8000-0000000000f2';
const TAXES = '01900000-0000-7000-8000-0000000000f3';
const ARCHIVED_TAG = '01900000-0000-7000-8000-0000000000f4';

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

const TAGS = [
  { id: SUPPLIERS, workspace_id: null, name: 'موردين' },
  { id: THE_SUPPLIERS, workspace_id: null, name: 'الموردين' },
  { id: TAXES, workspace_id: KITCHEN, name: 'ضرايب' },
  // Of an archived workspace: its items are not shown, and neither is it.
  { id: ARCHIVED_TAG, workspace_id: OLD_SHOP, name: 'قديم' },
];

const link = (id: string, tag_id: string, item_id: string, item_live = 1) => ({
  id,
  tag_id,
  item_id,
  item_live,
});
const LINKS = [
  link('l1', SUPPLIERS, 'i1'),
  link('l2', SUPPLIERS, 'i2'),
  link('l3', SUPPLIERS, 'i3'),
  link('l4', THE_SUPPLIERS, 'i3'),
  link('l5', TAXES, 'i1'),
];

const TABLES = {
  workspaces: [
    workspace(KITCHEN, 'مطبخ تجريبي', 'a1', null),
    workspace(OLD_SHOP, 'ورشة قديمة', 'a2', '2026-12-01T10:00:00.000Z'),
  ],
  tags: TAGS,
  item_tags: LINKS,
};

const WORDS = {
  'ar-EG': {
    direction: 'rtl',
    title: 'الوسوم',
    all: 'كل الشغل',
    three: '3 حاجات',
    one: 'حاجة واحدة',
    empty: 'مفيش وسوم لسه. أي #وسم بيتكتب في حاجة بيظهر هنا.',
    more: (name: string) => `إجراءات «${name}»`,
    rename: 'تغيير الاسم',
    merge: 'دمج في وسم تاني',
    delete: 'حذف',
    name: 'الاسم',
    taken: 'فيه وسم تاني بالاسم ده: «الموردين».',
    required: 'الاسم مطلوب.',
    mergeInstead: 'دمج في «الموردين»',
    renamed: 'الاسم اتغيّر لـ«مورّدين الخضار»',
    mergeTitle: 'دمج «موردين» في «الموردين»',
    moving: '3 حاجات هتاخد «الموردين».',
    already: 'حاجة واحدة منهم عليها الوسمين، وهيفضل عليها وسم واحد.',
    total: 'بعد الدمج «الموردين» هيبقى على 3 حاجات.',
    merged: '«موردين» اتدمج في «الموردين»',
    undo: 'تراجع',
    undone: 'التغيير اترجع',
    deleteTitle: 'حذف «ضرايب»؟',
    deleteMessage: 'هيتشال من حاجة واحدة.',
    deleted: '«ضرايب» اتحذف',
    tagsRow: 'الوسوم',
    back: 'رجوع',
  },
  'en-US': {
    direction: 'ltr',
    title: 'Tags',
    all: 'All workspaces',
    three: '3 items',
    one: '1 item',
    empty: 'No tags yet. Any #tag written in an item shows up here.',
    more: (name: string) => `Actions for “${name}”`,
    rename: 'Rename',
    merge: 'Merge into another tag',
    delete: 'Delete',
    name: 'Name',
    taken: 'Another tag has this name: “الموردين”.',
    required: 'A name is needed.',
    mergeInstead: 'Merge into “الموردين”',
    renamed: 'Renamed to “مورّدين الخضار”',
    mergeTitle: 'Merge “موردين” into “الموردين”',
    moving: '3 items will get “الموردين”.',
    already: '1 of them has both tags and keeps one.',
    total: 'Afterwards “الموردين” is on 3 items.',
    merged: '“موردين” merged into “الموردين”',
    undo: 'Undo',
    undone: 'Change undone',
    deleteTitle: 'Delete “ضرايب”?',
    deleteMessage: 'It comes off 1 item.',
    deleted: '“ضرايب” deleted',
    tagsRow: 'Tags',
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

  test('tenant-wide tags come first, then each live workspace, each with how many items carry it', async () => {
    await open(language, '/w/tags');
    expect(screen.getByRole('heading', { name: words.title })).toBeOnTheScreen();
    const all = within(screen.getByTestId('tags-all'));
    expect(all.getByText(words.all)).toBeOnTheScreen();
    expect(
      all
        .getAllByTestId(/^tag-[0-9a-f-]{36}$/)
        .map((row) => (row.props as { testID: string }).testID),
    ).toEqual([`tag-${THE_SUPPLIERS}`, `tag-${SUPPLIERS}`]);
    expect(within(screen.getByTestId(`tag-${SUPPLIERS}`)).getByText(words.three)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`tags-${KITCHEN}`)).getByText('مطبخ تجريبي'),
    ).toBeOnTheScreen();
    expect(within(screen.getByTestId(`tag-${TAXES}`)).getByText(words.one)).toBeOnTheScreen();
    expect(screen.queryByTestId(`tag-${ARCHIVED_TAG}`)).toBeNull();
    expect(direction()).toBe(words.direction);
  });

  test('the Workspaces tab opens the tag manager, and Back returns', async () => {
    await open(language, '/w');
    await fireEvent.press(
      within(screen.getByTestId('workspaces-tags')).getByRole('button', { name: words.tagsRow }),
    );
    expect(screen).toHavePathname('/w/tags');
    await fireEvent.press(
      within(screen.getByTestId('screen-tags')).getByRole('button', { name: words.back }),
    );
    expect(screen).toHavePathname('/w');
  });

  test('without tags it says where they come from', async () => {
    await open(language, '/w/tags', { tables: { ...TABLES, tags: [] } });
    expect(screen.getByText(words.empty)).toBeOnTheScreen();
  });

  test('a rename is one command, and its undo puts the old name back', async () => {
    await open(language, '/w/tags');
    await chooseAction(words.rename, words.more('موردين'));
    const field = await screen.findByLabelText(words.name);
    await fireEvent.changeText(field, '  ');
    await fireEvent.press(screen.getByTestId('tag-save'));
    expect(await screen.findByText(words.required)).toBeOnTheScreen();
    await fireEvent.changeText(field, 'مورّدين الخضار');
    await fireEvent.press(screen.getByTestId('tag-save'));
    await waitFor(() =>
      expect(writes()).toEqual([
        ['tags.update', { id: SUPPLIERS, patch: { name: 'مورّدين الخضار' } }],
      ]),
    );
    expect(await screen.findByText(words.renamed)).toBeOnTheScreen();
    await pressUndo(words);
    await waitFor(() =>
      expect(writes().at(-1)).toEqual([
        'tags.update',
        { id: SUPPLIERS, patch: { name: 'موردين' } },
      ]),
    );
    expect(await screen.findByText(words.undone)).toBeOnTheScreen();
  });

  test('a name another tag of the scope has, after normalizing, is not written: the merge is offered', async () => {
    await open(language, '/w/tags');
    await chooseAction(words.rename, words.more('موردين'));
    await fireEvent.changeText(await screen.findByLabelText(words.name), 'الموردين');
    await fireEvent.press(screen.getByTestId('tag-save'));
    expect(await screen.findByText(words.taken)).toBeOnTheScreen();
    expect(writes()).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: words.mergeInstead }));
    expect(await screen.findByText(words.mergeTitle)).toBeOnTheScreen();
    expect(screen.getByTestId('merge-moving')).toHaveTextContent(words.moving);
  });

  test('[F4.2-AC5] a merge shows its preview first, is one command, and one undo puts everything back', async () => {
    await open(language, '/w/tags');
    await chooseAction(words.merge, words.more('موردين'));
    const targets = within(await screen.findByTestId('merge-targets'));
    // A tenant-wide tag goes only into another tenant-wide one.
    expect(targets.queryByTestId(`merge-into-${TAXES}`)).toBeNull();
    await fireEvent.press(targets.getByTestId(`merge-into-${THE_SUPPLIERS}`));
    expect(await screen.findByText(words.mergeTitle)).toBeOnTheScreen();
    expect(screen.getByTestId('merge-moving')).toHaveTextContent(words.moving);
    expect(screen.getByTestId('merge-already')).toHaveTextContent(words.already);
    expect(screen.getByTestId('merge-total')).toHaveTextContent(words.total);
    expect(writes()).toEqual([]);
    await fireEvent.press(screen.getByTestId('merge-ok'));
    await waitFor(() =>
      expect(writes()).toEqual([['tags.merge', { id: SUPPLIERS, into: THE_SUPPLIERS }]]),
    );
    expect(await screen.findByText(words.merged)).toBeOnTheScreen();
    await pressUndo(words);
    await waitFor(() => expect(writes()).toHaveLength(7));
    expect(writes().slice(1)).toEqual([
      ['tags.remove', { item_id: 'i1', tag_id: THE_SUPPLIERS }],
      ['tags.remove', { item_id: 'i2', tag_id: THE_SUPPLIERS }],
      ['tags.restore', { id: SUPPLIERS }],
      ['tags.apply', { link_id: 'l1' }],
      ['tags.apply', { link_id: 'l2' }],
      ['tags.apply', { link_id: 'l3' }],
    ]);
  });

  test('a delete asks with the count first, and its undo brings the tag back on its items', async () => {
    await open(language, '/w/tags');
    await chooseAction(words.delete, words.more('ضرايب'));
    expect(await screen.findByText(words.deleteTitle)).toBeOnTheScreen();
    expect(screen.getByText(words.deleteMessage)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('tag-delete-ok'));
    await waitFor(() => expect(writes()).toEqual([['tags.delete', { id: TAXES }]]));
    expect(await screen.findByText(words.deleted)).toBeOnTheScreen();
    await pressUndo(words);
    await waitFor(() =>
      expect(writes().slice(1)).toEqual([
        ['tags.restore', { id: TAXES }],
        ['tags.apply', { link_id: 'l5' }],
      ]),
    );
  });
});

test('a merge of more than five items names the count on its button (bulk)', async () => {
  const many = Array.from({ length: 6 }, (_, n) =>
    link(`m${String(n)}`, SUPPLIERS, `x${String(n)}`),
  );
  await open('en-US', '/w/tags', { tables: { ...TABLES, item_tags: many } });
  await chooseAction('Merge into another tag', 'Actions for “موردين”');
  await fireEvent.press(
    within(await screen.findByTestId('merge-targets')).getByTestId(`merge-into-${THE_SUPPLIERS}`),
  );
  expect(await screen.findByRole('button', { name: 'Merge 6 items' })).toBeOnTheScreen();
});

test('a refused change says so, and offers no undo', async () => {
  await open('en-US', '/w/tags');
  jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('refused'));
  await chooseAction('Delete', 'Actions for “ضرايب”');
  await fireEvent.press(await screen.findByTestId('tag-delete-ok'));
  const toast = within(await screen.findByTestId('toast'));
  expect(toast.getByText('The change did not go through; nothing changed.')).toBeOnTheScreen();
  expect(toast.queryByRole('button', { name: 'Undo' })).toBeNull();
});
