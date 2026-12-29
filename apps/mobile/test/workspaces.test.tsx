// SPDX-License-Identifier: AGPL-3.0-only
// The workspace list of the home screen (F0.1 AC 1): what the device has of `workspaces`, read through the sync client.
// The query itself runs on PowerSync's SQLite in packages/sync; here the app shows its rows.
import { act, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { lookOf, WORKSPACES_QUERY } from '../src/workspaces/workspace-list';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

/** The three workspaces of `pnpm db:seed` (packages/db/src/seed.ts), in their order. */
const SEEDED = [
  { id: 'w1', name: 'مطعم زايد', kind: 'business', color: 'orange', icon: 'utensils' },
  { id: 'w2', name: 'Toctive', kind: 'business', color: 'blue', icon: 'code' },
  { id: 'w3', name: 'شخصي', kind: 'personal', color: 'green', icon: 'user' },
];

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
    .queryAllByTestId(/^workspace-w/)
    .map((row) => (row.props as { testID: string }).testID);
const direction = () => /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1];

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

test('the query leaves out archived and deleted workspaces and follows the order of the user', () => {
  expect(WORKSPACES_QUERY).toMatch(/FROM workspaces/);
  expect(WORKSPACES_QUERY).toMatch(/deleted_at IS NULL/);
  expect(WORKSPACES_QUERY).toMatch(/archived_at IS NULL/);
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
