// SPDX-License-Identifier: AGPL-3.0-only
// The root stack keeps the tabs below every screen above them (its anchor), so that a cold link to an item opens it over
// Today (F4.2-AC7). Whatever a cold link opens, the page then holds one frame of the tabs: one header, one tab bar, one
// notice of Safari's storage (F0.5 "Web specifics"), also when the screen passes on to Today.
import { act, waitFor } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';
import type * as ReactNative from 'react-native';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
// A phone shows no notice (storage-notice.native.tsx); here every frame that would show it in Safari marks its place.
jest.mock('../src/storage-notice', () => {
  const { View } = jest.requireActual<typeof ReactNative>('react-native');
  return { StorageNotice: () => <View testID="storage-notice" /> };
});

const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };
const ITEM = '01900000-0000-7000-8000-0000000000f1';
const before = Dimensions.get('window');

const resize = (width: number) =>
  act(() => {
    const window = { ...before, width };
    Dimensions.set({ window, screen: window });
  });

afterEach(async () => {
  await resize(before.width);
});

async function open(url: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: 'en-US' }] as unknown as ReturnType<typeof getLocales>);
  const fake = createFakeClient({ sync: SYNCED, tables: {} });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: url });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

/** Also what is hidden: a frame behind another is still in the page, and a screen reader or a search finds it. */
const all = (testID: string) => screen.queryAllByTestId(testID, { includeHiddenElements: true });

describe.each([
  ['a phone', 390],
  ['a wide window', 1280],
])('on %s', (_, width) => {
  test.each([
    ['the start', '/', '/today'],
    ['Today', '/today', '/today'],
    ['a link to a place this build does not have', '/letters', '/today'],
    ['the capture link', '/capture/text', '/today'],
    ['an item', `/i/${ITEM}`, `/i/${ITEM}`],
    ['search', '/search', '/search'],
    ['passkeys', '/passkeys', '/passkeys'],
  ])('a cold link to %s holds one frame of the tabs', async (_name, url, landing) => {
    await resize(width);
    await open(url);
    await waitFor(() => expect(screen).toHavePathname(landing));
    expect(all('storage-notice')).toHaveLength(1);
    expect(all('screen-today')).toHaveLength(1);
    if (width < 1024) expect(all('tab-bar')).toHaveLength(1);
    else expect(all('sidebar').length).toBeGreaterThanOrEqual(1);
  });
});
