// SPDX-License-Identifier: AGPL-3.0-only
// The Workspaces tab (F0.1 AC 1, F4.1, T4.1-05): what the device has of `workspaces`, read through the sync client, and
// the management of them, which writes `workspace.*` commands through it. The commands themselves run on PowerSync's
// SQLite in packages/sync and are tested in packages/core; here the app shows the rows and sends the right commands.
import {
  archiveWorkspace,
  CommandError,
  createWorkspace,
  reorderWorkspace,
  unarchiveWorkspace,
  updateWorkspace,
} from '@dawwen/core';
import type * as UI from '@dawwen/ui';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import type * as React from 'react';
import type * as ReactNative from 'react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { lookOf, WORKSPACES_QUERY } from '../src/workspaces/workspace-list';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
// The menu of packages/ui places itself by measuring its button, which Jest cannot. Its own tests are in packages/ui; here
// its entries are plain buttons, so the tests reach the actions of each row.
jest.mock('@dawwen/ui', () => {
  const ui = jest.requireActual<typeof UI>('@dawwen/ui');
  const { createElement } = jest.requireActual<typeof React>('react');
  const { Pressable, Text, View } = jest.requireActual<typeof ReactNative>('react-native');
  return {
    ...ui,
    Menu: ({ label, items }: UI.MenuProps) =>
      createElement(
        View,
        { 'aria-label': label, testID: `menu ${label}` },
        items.map((item) =>
          createElement(
            Pressable,
            {
              key: item.label,
              role: 'menuitem',
              'aria-label': item.label,
              'aria-disabled': item.isDisabled ?? false,
              disabled: item.isDisabled ?? false,
              onPress: item.onPress,
            },
            createElement(Text, null, item.label),
          ),
        ),
      ),
  };
});

const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

const row = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id,
  name,
  name_alt: null,
  kind: 'business',
  color: null,
  icon: null,
  vocabulary: '[]',
  sort_key: 'a1',
  archived_at: null,
  ...more,
});

/** The three workspaces of `pnpm db:seed` (packages/db/src/seed.ts), in their order. */
const SEEDED = [
  row('w1', 'مطعم زايد', { color: 'orange', icon: 'utensils', sort_key: 'a1' }),
  row('w2', 'Toctive', { color: 'blue', icon: 'code', sort_key: 'a2' }),
  row('w3', 'شخصي', {
    kind: 'personal',
    color: 'green',
    icon: 'user',
    name_alt: 'Personal',
    sort_key: 'a3',
  }),
];
const ARCHIVED = row('w4', 'ورشة قديمة', {
  archived_at: '2026-12-01T10:00:00.000Z',
  sort_key: 'a4',
});

let fake: ReturnType<typeof createFakeClient>;

async function openHome(language: 'ar-EG' | 'en-US', state: Partial<FakeState> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient(state);
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: '/w' });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const list = () => screen.getByTestId('workspaces');
const names = (): string[] =>
  within(list())
    .queryAllByTestId(/^workspace-w\d$/)
    .map((element) => (element.props as { testID: string }).testID);
const direction = () => /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1];
const write = () => jest.mocked(fake.client.write);

/** The entry of the menu of one workspace. */
const menuItem = (name: string, item: string, language: 'en' | 'ar' = 'en') =>
  within(
    screen.getByTestId(language === 'en' ? `menu More about ${name}` : `menu المزيد عن ${name}`),
  ).getByRole('menuitem', { name: item });

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});
afterEach(() => jest.restoreAllMocks());

test('[F0.1-AC1] the seeded Arabic workspaces show on the Workspaces tab, right to left, in their order', async () => {
  await openHome('ar-EG', { sync: SYNCED, tables: { workspaces: SEEDED } });
  expect(within(list()).getByRole('heading', { name: 'مساحات الشغل' })).toBeOnTheScreen();
  for (const { name } of SEEDED) expect(within(list()).getByText(name)).toBeOnTheScreen();
  expect(names()).toEqual(['workspace-w1', 'workspace-w2', 'workspace-w3']);
  expect(direction()).toBe('rtl');
});

test('[F0.1-AC1] in English the same workspaces keep their own names', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED } });
  expect(within(list()).getByRole('heading', { name: 'Workspaces' })).toBeOnTheScreen();
  expect(within(list()).getByText('مطعم زايد')).toBeOnTheScreen();
  expect(direction()).toBe('ltr');
});

test('[F0.1-AC1] a workspace that arrives later joins the list without a reload', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED.slice(0, 1) } });
  expect(names()).toEqual(['workspace-w1']);
  await act(() => fake.set({ tables: { workspaces: SEEDED } }));
  expect(names()).toEqual(['workspace-w1', 'workspace-w2', 'workspace-w3']);
});

test('while the query or the first sync runs, the list loads instead of saying it is empty', async () => {
  await openHome('en-US', { loading: true });
  expect(screen.getByLabelText('Loading workspaces…')).toBeOnTheScreen();

  // The query answered, but nothing has synced yet: no rows is no answer yet.
  await act(() => fake.set({ loading: false }));
  expect(screen.getByTestId('workspaces-loading')).toBeOnTheScreen();
  expect(screen.queryByText('No workspaces yet')).toBeNull();

  // What the device already has shows at once, also before a sync.
  await act(() => fake.set({ tables: { workspaces: SEEDED } }));
  expect(screen.queryByTestId('workspaces-loading')).toBeNull();
  expect(names()).toHaveLength(3);
});

test.each([
  ['en-US', 'No workspaces yet', 'New workspaces show up here.'],
  ['ar-EG', 'مفيش مساحات شغل لسه', 'مساحات الشغل الجديدة هتظهر هنا.'],
] as const)(
  'in %s, an account without workspaces says so after its first sync',
  async (language, title, message) => {
    await openHome(language, { sync: SYNCED });
    expect(screen.getByText(title)).toBeOnTheScreen();
    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(screen.queryByTestId('workspaces-loading')).toBeNull();
  },
);

test('the query reads archived workspaces too, leaves out deleted ones and follows the order of the user', () => {
  expect(WORKSPACES_QUERY).toMatch(/FROM workspaces/);
  expect(WORKSPACES_QUERY).toMatch(/deleted_at IS NULL/);
  expect(WORKSPACES_QUERY).not.toMatch(/archived_at IS NULL/);
  expect(WORKSPACES_QUERY).toMatch(/ORDER BY sort_key, id$/);
});

test('a workspace without a valid colour or icon gets one by its kind', () => {
  expect(lookOf({ kind: 'business', color: 'orange', icon: 'utensils' })).toEqual({
    color: 'orange',
    icon: 'utensils',
  });
  expect(lookOf({ kind: 'business', color: null, icon: null })).toEqual({
    color: 'slate',
    icon: 'briefcase',
  });
  expect(lookOf({ kind: 'personal', color: 'mauve', icon: 'rocket' })).toEqual({
    color: 'slate',
    icon: 'user',
  });
});

test('[F4.1-AC5] an archived workspace leaves the list for the Archived part, with its badge, and comes back with one tap', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: [...SEEDED, ARCHIVED] } });
  expect(within(screen.getByTestId('workspaces-live')).queryByText('ورشة قديمة')).toBeNull();
  const archived = screen.getByTestId('workspaces-archived');
  expect(within(archived).getByRole('heading', { name: 'Archived' })).toBeOnTheScreen();
  expect(within(archived).getByText('ورشة قديمة')).toBeOnTheScreen();
  // The heading, and the badge of the row: not only its place says that it is archived.
  expect(within(archived).getAllByText('Archived')).toHaveLength(2);

  await fireEvent.press(within(archived).getByRole('button', { name: 'Restore' }));
  expect(write()).toHaveBeenCalledWith(unarchiveWorkspace, { id: 'w4' });
  expect(await screen.findByText('“ورشة قديمة” is back')).toBeOnTheScreen();
});

test('archiving a business writes the command and offers to restore it; Personal cannot be archived', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED } });
  expect(menuItem('شخصي', 'Edit')).toBeOnTheScreen();
  expect(
    within(screen.getByTestId('menu More about شخصي')).queryByRole('menuitem', { name: 'Archive' }),
  ).toBeNull();

  await fireEvent.press(menuItem('Toctive', 'Archive'));
  expect(write()).toHaveBeenCalledWith(archiveWorkspace, { id: 'w2' });
  expect(await screen.findByText('“Toctive” archived')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Restore' }));
  expect(write()).toHaveBeenLastCalledWith(unarchiveWorkspace, { id: 'w2' });
});

test('[T4.2-07] a live workspace opens its page of projects; an archived one does not open', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: [...SEEDED, ARCHIVED] } });
  // Only the restore button and the menu of an archived row can be pressed, not the row itself.
  expect(within(screen.getByTestId('workspace-w4')).queryByText('ورشة قديمة')).toBeOnTheScreen();
  expect(
    within(screen.getByTestId('workspace-w4'))
      .queryAllByRole('button')
      .some((button) => within(button).queryByText('ورشة قديمة') !== null),
  ).toBe(false);
  await fireEvent.press(screen.getByText('Toctive'));
  expect(screen).toHavePathname('/w/w2');
  expect(screen.queryByText('Edit workspace')).toBeNull();
});

test('[F4.1-AC6] a new business is created on the device with its look and vocabulary, at the end of the list', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: [...SEEDED, ARCHIVED] } });
  await fireEvent.press(screen.getByRole('button', { name: 'New workspace' }));
  expect(screen.getByRole('heading', { name: 'New workspace' })).toBeOnTheScreen();

  await fireEvent.changeText(screen.getByTestId('workspace-name'), '  مطبخ التجمع ');
  await fireEvent.changeText(screen.getByTestId('workspace-name-alt'), 'Tagamoa Kitchen');
  await fireEvent.press(screen.getByRole('radio', { name: 'Teal' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Coffee' }));

  await fireEvent.changeText(screen.getByTestId('term'), 'المعادي');
  await fireEvent.changeText(screen.getByTestId('term-variants'), 'Maadi، el ma3adi, Maadi');
  await fireEvent.press(screen.getByRole('radio', { name: 'Place' }));
  await fireEvent.press(screen.getByTestId('term-add'));
  expect(screen.getByText('1 of 200 words')).toBeOnTheScreen();
  expect(screen.getByText('Maadi · el ma3adi')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('workspace-save'));
  expect(write()).toHaveBeenCalledTimes(1);
  const [command, args] = write().mock.calls[0]!;
  expect(command).toBe(createWorkspace);
  expect(args).toEqual({
    id: '019b6a00-0000-7000-8000-000000000001',
    sort_key: expect.any(String) as string,
    name: 'مطبخ التجمع',
    name_alt: 'Tagamoa Kitchen',
    color: 'teal',
    icon: 'coffee',
    vocabulary: [{ term: 'المعادي', variants: ['Maadi', 'el ma3adi'], kind: 'place' }],
  });
  // After every workspace, the archived one included.
  expect((args as { sort_key: string }).sort_key > 'a4').toBe(true);
  expect(createWorkspace.args.safeParse(args).success).toBe(true);
  expect(await screen.findByText('“مطبخ التجمع” created')).toBeOnTheScreen();
});

test.each(['مطعم زايد ', 'مطعّم زايد', 'ورشة قديمه'])(
  '[F4.1-AC2] "%s" is refused as a duplicate after normalization, archived names included',
  async (name) => {
    await openHome('en-US', { sync: SYNCED, tables: { workspaces: [...SEEDED, ARCHIVED] } });
    await fireEvent.press(screen.getByRole('button', { name: 'New workspace' }));
    await fireEvent.changeText(screen.getByTestId('workspace-name'), name);
    await fireEvent.press(screen.getByTestId('workspace-save'));
    expect(screen.getByText('Another workspace already has this name.')).toBeOnTheScreen();
    expect(write()).not.toHaveBeenCalled();
  },
);

test('a name is required, and a refusal from the device database shows on the name', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED } });
  await fireEvent.press(screen.getByRole('button', { name: 'New workspace' }));
  await fireEvent.press(screen.getByTestId('workspace-save'));
  expect(screen.getByText('A name is required.')).toBeOnTheScreen();
  expect(write()).not.toHaveBeenCalled();

  // Another device's workspace of the same name arrived after the check.
  write().mockRejectedValueOnce(new CommandError('E_CONFLICT_NATURAL_KEY'));
  await fireEvent.changeText(screen.getByTestId('workspace-name'), 'Studio');
  await fireEvent.press(screen.getByTestId('workspace-save'));
  expect(await screen.findByText('Another workspace already has this name.')).toBeOnTheScreen();
});

test('editing sends only the fields that changed; the Personal workspace can be renamed', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED } });
  await fireEvent.press(menuItem('شخصي', 'Edit'));
  expect(screen.getByText('Edit workspace')).toBeOnTheScreen();
  expect(screen.getByTestId('workspace-name').props).toMatchObject({ value: 'شخصي' });
  // Saving without a change writes nothing.
  await fireEvent.press(screen.getByTestId('workspace-save'));
  expect(write()).not.toHaveBeenCalled();

  await fireEvent.press(menuItem('شخصي', 'Edit'));
  await fireEvent.changeText(screen.getByTestId('workspace-name'), 'البيت');
  await fireEvent.press(screen.getByTestId('workspace-save'));
  expect(write()).toHaveBeenCalledWith(updateWorkspace, { id: 'w3', patch: { name: 'البيت' } });
});

test('words are added and removed in the vocabulary, with their limits', async () => {
  const vocabulary = [{ term: 'المنيو', variants: [], kind: 'product' }];
  await openHome('en-US', {
    sync: SYNCED,
    tables: { workspaces: [row('w1', 'مطعم زايد', { vocabulary: JSON.stringify(vocabulary) })] },
  });
  await fireEvent.press(menuItem('مطعم زايد', 'Edit'));
  expect(screen.getByText('المنيو')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('term-add'));
  expect(screen.getByText('The word is required.')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByTestId('term'), ' المنيو ');
  await fireEvent.press(screen.getByTestId('term-add'));
  expect(screen.getByText('This word is already in the list.')).toBeOnTheScreen();

  await fireEvent.press(screen.getByLabelText('Remove “المنيو”'));
  expect(screen.getByText('No words yet.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('workspace-save'));
  expect(write()).toHaveBeenCalledWith(updateWorkspace, { id: 'w1', patch: { vocabulary: [] } });
});

test('moving a workspace gives it a key between its new neighbours', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED } });
  await fireEvent.press(menuItem('مطعم زايد', 'Move down'));
  const [command, args] = write().mock.calls[0]!;
  expect(command).toBe(reorderWorkspace);
  const { id, sort_key } = args as { id: string; sort_key: string };
  expect(id).toBe('w1');
  expect(sort_key > 'a2' && sort_key < 'a3').toBe(true);

  await fireEvent.press(menuItem('Toctive', 'Move up'));
  const moved = write().mock.calls[1]![1] as { sort_key: string };
  expect(moved.sort_key < 'a1').toBe(true);
});

test('permanent deletion is reached from an archived workspace and says what it will do', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: [...SEEDED, ARCHIVED] } });
  await fireEvent.press(menuItem('ورشة قديمة', 'Delete permanently'));
  expect(screen.getByText('Delete “ورشة قديمة” permanently?')).toBeOnTheScreen();
  expect(screen.getByText(/wait 7 days/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'OK' }));
  expect(write()).not.toHaveBeenCalled();
});

test('a refused command says why', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED } });
  write().mockRejectedValueOnce(new CommandError('E_WORKSPACE_PERSONAL_LOCKED'));
  await fireEvent.press(menuItem('Toctive', 'Archive'));
  expect(
    await screen.findByText(/The Personal workspace cannot be archived or deleted/),
  ).toBeOnTheScreen();
});

test('[F4.1-AC7] in Arabic the sheet runs right to left and every control has an Arabic name', async () => {
  await openHome('ar-EG', { sync: SYNCED, tables: { workspaces: SEEDED } });
  await fireEvent.press(screen.getByRole('button', { name: 'مساحة شغل جديدة' }));
  expect(direction()).toBe('rtl');
  // A group is no element of its own for screen readers in Jest: its name is on the view around the choices.
  for (const group of ['اللون', 'الأيقونة', 'نوع الكلمة']) {
    expect(screen.getByLabelText(group).props).toMatchObject({ role: 'radiogroup' });
  }
  expect(screen.getByRole('radio', { name: 'أخضر مزرق' })).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'مطعم' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'إنشاء' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText('اقفل'));
  for (const action of ['تعديل', 'نقل لأعلى', 'نقل لأسفل', 'أرشفة']) {
    expect(menuItem('مطعم زايد', action, 'ar')).toBeOnTheScreen();
  }
});

test('[F4.1-AC6] two businesses that two devices created offline with one key can still be moved', async () => {
  // Both devices put their business after Personal while offline, in the same gap: the same key arrived twice.
  const tied = [
    row('w3', 'شخصي', { kind: 'personal', sort_key: 'a0' }),
    row('w5', 'Device A', { sort_key: 'n' }),
    row('w6', 'Device B', { sort_key: 'n' }),
  ];
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: tied } });
  await fireEvent.press(menuItem('شخصي', 'Move down'));
  expect(screen.queryByText(/went wrong|could not be changed/)).toBeNull();
  const keys = new Map(
    write().mock.calls.map(([command, args]) => {
      expect(command).toBe(reorderWorkspace);
      const { id, sort_key } = args as { id: string; sort_key: string };
      return [id, sort_key] as const;
    }),
  );
  const key = (id: string) => keys.get(id) ?? tied.find((r) => r.id === id)?.sort_key ?? '';
  expect(key('w5') < key('w3')).toBe(true);
  expect(key('w3') < key('w6') || (key('w3') === key('w6') && 'w3' < 'w6')).toBe(true);
});

test('a spelling longer than 60 letters is refused at the field instead of failing the save', async () => {
  await openHome('en-US', { sync: SYNCED, tables: { workspaces: SEEDED } });
  await fireEvent.press(menuItem('Toctive', 'Edit'));
  await fireEvent.changeText(screen.getByTestId('term'), 'المعادي');
  await fireEvent.changeText(screen.getByTestId('term-variants'), `Maadi, ${'m'.repeat(61)}`);
  await fireEvent.press(screen.getByTestId('term-add'));
  expect(screen.getByText('Each spelling can be up to 60 letters.')).toBeOnTheScreen();
  expect(screen.getByText('0 of 200 words')).toBeOnTheScreen();
});
