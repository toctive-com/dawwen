// SPDX-License-Identifier: AGPL-3.0-only
// The app around the sync client (T0.5-07): it starts with the session, and `user_settings.theme` and
// `user_settings.locale` replace the choice of each device. The client itself is tested in packages/sync.
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Appearance } from 'react-native';
import type { DeviceApi } from '../src/sync/api';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));

let fake: ReturnType<typeof createFakeClient>;
let api: jest.Mocked<DeviceApi>;

function startWith(state: Partial<FakeState> = {}) {
  fake = createFakeClient(state);
  api = {
    token: jest.fn(),
    upload: jest.fn(),
    setLocale: jest.fn((_locale: 'ar' | 'en') => Promise.resolve()),
  };
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api } as never);
  // As the real database: a stored `settings.update` changes the row, which screens then read.
  jest.mocked(fake.client.write).mockImplementation((_command, args) => {
    const { patch } = args as { patch: Record<string, unknown> };
    const [row] = fake.client.state.tables['user_settings'] ?? [];
    if (row) fake.set({ tables: { user_settings: [{ ...row, ...patch }] } });
    return Promise.resolve('command');
  });
}

const settings = (theme: string, locale: string) => ({
  tables: { user_settings: [{ theme, locale }] },
});
const radio = (name: string) => screen.getByRole('radio', { name });
const direction = () => /"direction":"(rtl|ltr)"/.exec(JSON.stringify(screen.toJSON()))?.[1];
const writes = () =>
  jest.mocked(fake.client.write).mock.calls.map(([command, args]) => [command.name, args]);

/** The session is read from the store first; then the sync starts. */
async function open(initialUrl: string) {
  await renderRouter('./app', { initialUrl });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

beforeEach(() => {
  // The first test signs out.
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

test('[T0.5-07] the signed-in user syncs from the start, and what waits from an older build goes again', async () => {
  startWith();
  await renderRouter('./app', { initialUrl: '/settings/account' });
  expect(startSync).toHaveBeenCalledWith(
    {
      status: 'signed_in',
      userId: SIGNED_IN.userId,
      tenantId: SIGNED_IN.tenantId,
      deviceId: SIGNED_IN.deviceId,
      isOffline: expect.any(Boolean) as boolean,
    },
    expect.anything(),
  );
  await waitFor(() => expect(fake.client.replayRejected).toHaveBeenCalled());
  expect(fake.client.connect).toHaveBeenCalledTimes(1);

  // A refresh changes the state of the session, not who is signed in.
  expect(startSync).toHaveBeenCalledTimes(1);

  await fireEvent.press(screen.getByTestId('sign-out'));
  await waitFor(() => expect(fake.client.close).toHaveBeenCalled());
});

test('[T0.5-07] the theme and the language of the account replace what this device chose', async () => {
  startWith(settings('dark', 'en'));
  await open('/dev/tokens');
  expect(radio('use dark')).toBeChecked();
  expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('dark');
  expect(direction()).toBe('ltr');

  // Another device changed them.
  await act(() => fake.set(settings('light', 'ar')));
  expect(radio('use light')).toBeChecked();
  expect(direction()).toBe('rtl');
  // What arrives is not sent back to the account, but this device now gets its mails in that language.
  expect(writes()).toEqual([]);
  expect(api.setLocale).toHaveBeenLastCalledWith('ar');
});

test('[T0.5-07] a theme chosen here becomes the one of the account', async () => {
  startWith(settings('system', 'ar'));
  await open('/dev/tokens');
  // Taking the account's language told the server already.
  await waitFor(() => expect(api.setLocale).toHaveBeenCalledWith('ar'));
  api.setLocale.mockClear();
  await fireEvent.press(screen.getByRole('radio', { name: 'use dark' }));
  expect(writes()).toEqual([['settings.update', { group: 'general', patch: { theme: 'dark' } }]]);
  expect(api.setLocale).not.toHaveBeenCalled();
});

test('[T0.3-04] a language chosen here goes to the account and to this device, also after a time offline', async () => {
  startWith(settings('system', 'ar'));
  await open('/dev/language');
  await waitFor(() => expect(api.setLocale).toHaveBeenCalledWith('ar'));
  api.setLocale.mockClear();
  api.setLocale.mockRejectedValueOnce(new Error('offline'));
  await fireEvent.press(screen.getByRole('radio', { name: 'English' }));
  expect(writes()).toEqual([['settings.update', { group: 'general', patch: { locale: 'en' } }]]);
  expect(api.setLocale).toHaveBeenCalledWith('en');

  await act(() => fake.set({ connected: true }));
  await waitFor(() => expect(api.setLocale).toHaveBeenCalledTimes(2));
  expect(api.setLocale).toHaveBeenLastCalledWith('en');

  // Confirmed: the next connection sends nothing.
  await act(() => fake.set({ connected: false }));
  await act(() => fake.set({ connected: true }));
  expect(api.setLocale).toHaveBeenCalledTimes(2);
});

test('[T0.5-07] a choice made before the first sync is written once the settings arrive, not replaced by them', async () => {
  startWith();
  // The row of the user is not on the device yet, so the command finds nothing.
  jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('E_NOT_FOUND'));
  await open('/dev/tokens');
  await fireEvent.press(screen.getByRole('radio', { name: 'use dark' }));

  await act(() => fake.set(settings('light', 'en')));
  expect(radio('use dark')).toBeChecked();
  expect(direction()).toBe('ltr');
  expect(writes()).toEqual([
    ['settings.update', { group: 'general', patch: { theme: 'dark' } }],
    ['settings.update', { group: 'general', patch: { theme: 'dark' } }],
  ]);
});

test('[T0.5-13] the row echoing an older choice of this device, while a newer one is stored, does not take it back', async () => {
  startWith(settings('dark', 'en'));
  await open('/dev/tokens');
  // Each write is stored only when the test says so, as a slow database (Firefox's shared worker) does.
  const stores: (() => void)[] = [];
  jest.mocked(fake.client.write).mockImplementation(
    () =>
      new Promise((resolve) => {
        stores.push(() => resolve('command'));
      }),
  );
  await fireEvent.press(radio('use light'));
  await fireEvent.press(radio('use dark'));

  // The first write is stored and the row shows it, while the second is still being written.
  await act(async () => {
    stores[0]?.();
    await Promise.resolve();
    fake.set(settings('light', 'en'));
  });
  expect(radio('use dark')).toBeChecked();

  // So light is still a choice, and the press writes it.
  await fireEvent.press(radio('use light'));
  expect(writes().map(([, args]) => args)).toEqual(
    ['light', 'dark', 'light'].map((theme) => ({ group: 'general', patch: { theme } })),
  );
  // The echo of the second write comes while the third is still being written; then all are stored.
  await act(() => fake.set(settings('dark', 'en')));
  expect(radio('use light')).toBeChecked();
  await act(async () => {
    for (const store of stores) store();
    await Promise.resolve();
  });
  await act(() => fake.set(settings('light', 'en')));
  expect(radio('use light')).toBeChecked();

  // Once all is stored, the row is the account's again: another device's change shows.
  await act(() => fake.set(settings('dark', 'en')));
  expect(radio('use dark')).toBeChecked();
});

/** Each write of the fake is stored only when the test says so, as a slow database does. */
function holdWrites() {
  const stores: { resolve: () => void; reject: () => void }[] = [];
  jest.mocked(fake.client.write).mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        stores.push({
          resolve: () => resolve('command'),
          reject: () => reject(new Error('E_VALIDATION')),
        });
      }),
  );
  return stores;
}

test('[T0.5-13] a change from elsewhere while a choice here is being stored shows once it is stored', async () => {
  startWith(settings('dark', 'en'));
  await open('/dev/tokens');
  const stores = holdWrites();
  await fireEvent.press(radio('use light'));

  // Another tab on the same database: the echo of light, then its own dark, both while light is being written.
  await act(() => fake.set(settings('light', 'en')));
  await act(() => fake.set(settings('dark', 'en')));
  expect(radio('use light')).toBeChecked();

  await act(async () => {
    stores[0]?.resolve();
    await Promise.resolve();
  });
  expect(radio('use dark')).toBeChecked();
});

test('[T0.5-13] a theme that the command refuses gives way to the row once the write settles', async () => {
  startWith(settings('dark', 'en'));
  await open('/dev/tokens');
  const stores = holdWrites();
  await fireEvent.press(radio('use light'));
  expect(radio('use light')).toBeChecked();

  await act(async () => {
    stores[0]?.reject();
    await Promise.resolve();
  });
  expect(radio('use dark')).toBeChecked();
  // Refused with the row there: nothing waits to be written again.
  await act(() => fake.set(settings('dark', 'ar')));
  expect(writes()).toHaveLength(1);
});

test('[T0.5-13] the language follows the same rules: no echo while stored, the row once settled', async () => {
  startWith(settings('system', 'en'));
  await open('/dev/language');
  const stores = holdWrites();
  await fireEvent.press(radio('العربية'));
  await fireEvent.press(radio('English'));

  // The echo of Arabic while English is being written does not take English back.
  await act(() => fake.set(settings('system', 'ar')));
  expect(radio('English')).toBeChecked();
  expect(direction()).toBe('ltr');

  // Arabic is stored, English refused: the row's Arabic shows once both have settled.
  await act(async () => {
    stores[0]?.resolve();
    stores[1]?.reject();
    await Promise.resolve();
  });
  expect(radio('العربية')).toBeChecked();
  expect(direction()).toBe('rtl');
});

test('a device whose database cannot be opened keeps its own choice', async () => {
  jest.mocked(startSync).mockRejectedValue(new Error('keystore unavailable'));
  await renderRouter('./app', { initialUrl: '/dev/tokens' });
  await fireEvent.press(screen.getByRole('radio', { name: 'use dark' }));
  expect(radio('use dark')).toBeChecked();
});
