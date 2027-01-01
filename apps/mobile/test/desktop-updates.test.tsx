// SPDX-License-Identifier: AGPL-3.0-only
// The updates of the desktop app in Settings → About (F0.7, T0.7-10): the channel, the check, and an install that waits
// while commands wait for their upload (02-architecture §9.1). The signature itself is checked in Rust
// (apps/desktop/src-tauri/src/updater.rs, F0.7 AC 5).
import { DirectionProvider } from '@dawwen/ui';
import { IDLE_SYNC_STATE } from '@dawwen/sync/status';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { isTauri } from '@tauri-apps/api/core';
import {
  createDesktopUpdater,
  type DesktopUpdater,
  problemOf,
  type UpdateChannel,
  type UpdateOffer,
} from '../src/desktop-update/bridge';
import { installGate } from '../src/desktop-update/install-gate';
import { I18nProvider } from '../src/i18n';
import { openExternal } from '../src/open-external';
import { DesktopUpdates } from '../src/settings/content/desktop-updates';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false), invoke: jest.fn() }));
jest.mock('../src/open-external', () => ({ openExternal: jest.fn() }));

const OFFER: UpdateOffer = {
  version: '1.2.0',
  notes: 'Faster sync',
  installsInPlace: true,
  releasePage: 'https://github.com/toctive-com/dawwen/releases/tag/desktop-v1.2.0',
};

/** updater.rs rejects with a word, as every Tauri command does, not with an `Error`. */
const rejectWith = (word: string): Promise<never> =>
  // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the shape of a Tauri rejection
  Promise.reject(word);

function fakeUpdater(check: () => Promise<UpdateOffer | null> = () => Promise.resolve(OFFER)) {
  return {
    channel: jest.fn((): Promise<UpdateChannel> => Promise.resolve('stable')),
    setChannel: jest.fn((_channel: UpdateChannel): Promise<void> => Promise.resolve()),
    check: jest.fn(check),
    // The real one ends the app; a test sees only that it was called.
    install: jest.fn((): Promise<void> => new Promise(() => undefined)),
  } satisfies DesktopUpdater;
}

const pendingState = (pending: number, connected: boolean) => ({
  sync: { ...IDLE_SYNC_STATE, pending, connected },
});

async function show(updater: DesktopUpdater, sync = createFakeClient(pendingState(0, true))) {
  await render(
    <AppThemeProvider>
      <I18nProvider>
        <DirectionProvider direction="ltr">
          <SyncProvider client={sync.client}>
            <DesktopUpdates updater={updater} />
          </SyncProvider>
        </DirectionProvider>
      </I18nProvider>
    </AppThemeProvider>,
  );
  return sync;
}

describe('the bridge', () => {
  afterEach(() => jest.mocked(isTauri).mockReturnValue(false));

  test('[T0.7-10] a browser and a phone have no desktop updater', () => {
    expect(createDesktopUpdater({ invoke: jest.fn() })).toBeUndefined();
  });

  test('[T0.7-10] calls the commands of updater.rs and reads an unknown channel as stable', async () => {
    jest.mocked(isTauri).mockReturnValue(true);
    const invoke = jest.fn((command: string) =>
      Promise.resolve(command === 'updater_channel' ? 'nightly' : null),
    );
    const updater = createDesktopUpdater({ invoke: invoke as never });
    await expect(updater?.channel()).resolves.toBe('stable');
    await updater?.setChannel('beta');
    expect(invoke).toHaveBeenCalledWith('updater_set_channel', { channel: 'beta' });
    await expect(updater?.check()).resolves.toBeNull();
    await updater?.install();
    expect(invoke).toHaveBeenCalledWith('updater_install');
  });

  test.each([
    ['refused', 'refused'],
    ['off', 'off'],
    ['manual', 'manual'],
    ['unavailable', 'unavailable'],
    [new Error('bridge gone'), 'unavailable'],
    ['something else', 'unavailable'],
  ])('[T0.7-10] reads the error %p as %s', (error, problem) => {
    expect(problemOf(error)).toBe(problem);
  });
});

test.each([
  [0, false, 'ready'],
  [0, true, 'ready'],
  [3, true, 'uploading'],
  [3, false, 'offline'],
] as const)(
  '[T0.7-10] with %i commands waiting, connected %s, the install is %s',
  (pending, connected, gate) => {
    expect(installGate({ pending, connected })).toBe(gate);
  },
);

describe('Settings → About → Updates', () => {
  test('[T0.7-10] shows nothing outside the desktop app', async () => {
    await render(
      <I18nProvider>
        <DesktopUpdates />
      </I18nProvider>,
    );
    expect(screen.queryByTestId('desktop-updates')).toBeNull();
  });

  test('[T0.7-10] checks when it opens and installs at once when nothing waits for upload', async () => {
    const updater = fakeUpdater();
    await show(updater);
    expect(await screen.findByText('Version 1.2.0 is available.')).toBeOnTheScreen();
    expect(screen.getByText('Faster sync')).toBeOnTheScreen();
    expect(updater.check).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Install and restart' }));
    await waitFor(() => expect(updater.install).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Installing version 1.2.0…')).toBeOnTheScreen();
  });

  test('[T0.7-10] waits for the upload of the queue before it installs (02 §9.1)', async () => {
    const updater = fakeUpdater();
    const sync = await show(updater, createFakeClient(pendingState(2, true)));
    await fireEvent.press(await screen.findByRole('button', { name: 'Install and restart' }));
    expect(screen.getByText('Uploading your edits first…')).toBeOnTheScreen();
    expect(sync.client.syncNow).toHaveBeenCalled();
    expect(updater.install).not.toHaveBeenCalled();
    await act(() => sync.set(pendingState(0, true)));
    await waitFor(() => expect(updater.install).toHaveBeenCalledTimes(1));
  });

  test('[T0.7-10] offline with a queue, the update waits for the network or for «Later»', async () => {
    const updater = fakeUpdater();
    const sync = await show(updater, createFakeClient(pendingState(1, false)));
    await fireEvent.press(await screen.findByRole('button', { name: 'Install and restart' }));
    expect(screen.getByTestId('update-waiting')).toHaveTextContent(/This device is offline/);
    await fireEvent.press(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByTestId('update-waiting')).toBeNull();
    await act(() => sync.set(pendingState(0, true)));
    expect(updater.install).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Install and restart' })).toBeOnTheScreen();
  });

  test('[T0.7-10] a refused update says so and installs nothing', async () => {
    const updater = fakeUpdater();
    updater.install.mockImplementation(() => rejectWith('refused'));
    await show(updater);
    await fireEvent.press(await screen.findByRole('button', { name: 'Install and restart' }));
    expect(
      await screen.findByText('The update was refused: its signature is not valid.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Install and restart' })).toBeNull();
  });

  test('[T0.7-10] a build without the updater key says it cannot update itself', async () => {
    await show(fakeUpdater(() => rejectWith('off')));
    expect(
      await screen.findByText('This build cannot update itself: it has no update key.'),
    ).toBeOnTheScreen();
  });

  test('[T0.7-10] a .deb or .rpm opens the release page instead of installing', async () => {
    await show(fakeUpdater(() => Promise.resolve({ ...OFFER, installsInPlace: false })));
    await fireEvent.press(await screen.findByRole('button', { name: 'Open the release page' }));
    expect(openExternal).toHaveBeenCalledWith(OFFER.releasePage);
    expect(screen.queryByRole('button', { name: 'Install and restart' })).toBeNull();
  });

  test('[T0.7-10] moving to beta stores the channel and checks it', async () => {
    const updater = fakeUpdater(() => Promise.resolve(null));
    await show(updater);
    expect(await screen.findByText('This is the newest version.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Beta' }));
    await waitFor(() => expect(updater.check).toHaveBeenCalledTimes(2));
    expect(updater.setChannel).toHaveBeenCalledWith('beta');
  });
});
