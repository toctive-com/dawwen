// SPDX-License-Identifier: AGPL-3.0-only
// What the user sees of sync (T0.5-10): the indicator, its details, the "update required" banner and the `sync_rejected`
// notice. What the states mean is tested in packages/sync (status.test.ts); here the app shows them.
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import type { SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const SYNCED: SyncState = {
  connected: true,
  connecting: false,
  uploading: false,
  downloading: false,
  hasSynced: true,
  // 09:05 in Cairo (UTC+2).
  lastSyncedAt: '2026-12-24T07:05:00.000Z',
  pending: 0,
  kept: 0,
  updateRequired: false,
  heldForUpdate: false,
  uploadFailed: false,
  downloadFailed: false,
};

let fake: ReturnType<typeof createFakeClient>;

async function openApp(language: 'en-US' | 'ar-EG' = 'en-US') {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient();
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app');
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const show = (change: Partial<SyncState>) =>
  act(() => fake.set({ sync: { ...SYNCED, ...change } }));
const indicator = () => screen.getByTestId('sync-status');

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest.useFakeTimers({ now: new Date('2026-12-24T10:00:00.000Z'), advanceTimers: true });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test.each<[string, Partial<SyncState>, string]>([
  ['synced', {}, 'Synced'],
  ['syncing', { pending: 1, uploading: true }, 'Syncing…'],
  [
    'offline, with the count of waiting changes',
    { connected: false, pending: 3 },
    'Offline · 3 changes waiting',
  ],
  ['offline, nothing waiting', { connected: false }, 'Offline'],
  ['error', { uploadFailed: true }, 'Sync problem'],
])('[T0.5-10] the indicator says %s', async (_, change, text) => {
  await openApp();
  await show(change);
  expect(indicator()).toHaveAccessibleName(text);
});

test('[T0.5-10] the details show the last sync in Cairo time and the waiting changes, and sync now', async () => {
  await openApp();
  await show({ pending: 2, uploading: true });
  await fireEvent.press(indicator());
  expect(screen.getByTestId('sync-detail-status')).toHaveTextContent(/Syncing…/);
  expect(screen.getByTestId('sync-detail-last')).toHaveTextContent(/Today, 9:05 AM/);
  expect(screen.getByTestId('sync-detail-pending')).toHaveTextContent(/2/);
  // Nothing waits for an update.
  expect(screen.queryByTestId('sync-waiting-for-update')).toBeNull();

  await fireEvent.press(screen.getByTestId('sync-now'));
  expect(fake.client.syncNow).toHaveBeenCalledTimes(1);
});

test('[T0.5-10] before the first sync the details say so', async () => {
  await openApp();
  await show({ hasSynced: false, lastSyncedAt: undefined });
  await fireEvent.press(indicator());
  expect(screen.getByTestId('sync-detail-last')).toHaveTextContent(/Not yet/);
});

test('[F0.5-AC12] a refused build shows the banner, counts what it kept as waiting for an update, and the app keeps working', async () => {
  await openApp();
  await show({ pending: 2 });
  await show({ pending: 2, updateRequired: true });
  expect(screen.getByTestId('update-required')).toHaveTextContent(
    'Update the app to keep syncing. Your recordings and edits are kept on this device.',
  );
  expect(indicator()).toHaveAccessibleName('Sync problem');
  // Not refused yet, so not kept: no notice.
  expect(screen.queryByTestId('toast')).toBeNull();
  // The 426 of the upload moves the queue to the kept commands, and the notice comes, once.
  await show({ pending: 0, kept: 2, updateRequired: true });
  expect(screen.getByTestId('toast')).toHaveTextContent(/2 changes are waiting for an app update/);
  await show({ pending: 0, kept: 3, updateRequired: true });
  expect(screen.getByTestId('toast')).toHaveTextContent(/2 changes are waiting/);
  await fireEvent.press(screen.getByRole('button', { name: 'Details' }));
  expect(screen.getByTestId('sync-detail-pending')).toHaveTextContent(/0/);
  expect(screen.getByTestId('sync-waiting-for-update')).toHaveTextContent(
    /3 changes waiting for an update/,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  // The screen below still works.
  await fireEvent.press(screen.getByTestId('sign-out'));
  await waitFor(() => expect(fake.client.close).toHaveBeenCalled());
});

test('[F0.5-AC12] commands kept back raise sync_rejected, whose action opens the row of the details', async () => {
  await openApp();
  await show({});
  await show({ kept: 1 });
  expect(screen.getByTestId('toast')).toHaveTextContent(/1 change is waiting for an app update/);
  await fireEvent.press(screen.getByRole('button', { name: 'Details' }));
  expect(screen.getByTestId('sync-waiting-for-update')).toHaveTextContent(
    /1 change waiting for an update/,
  );
});

test('[F0.5-AC12] what was kept before this start shows in the details, without a notice', async () => {
  await openApp('ar-EG');
  await show({ kept: 3 });
  expect(screen.queryByTestId('toast')).toBeNull();
  await fireEvent.press(indicator());
  expect(screen.getByTestId('sync-waiting-for-update')).toHaveTextContent(/3 تعديلات مستنية تحديث/);
});

test('signed out, there is no indicator', async () => {
  items.delete('dawwen.session');
  fake = createFakeClient();
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app');
  await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  expect(screen.queryByTestId('sync-status')).toBeNull();
});
