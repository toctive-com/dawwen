// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Assistant → form of address and grammatical gender (E0 F0.9, T0.9-15): «إنت» by default (D-034), the
// gender never seeded and neutral when unset (D-101). The form is `ai_prefs.address_form`, the gender the scalar
// `address_gender` (`m`/`f`/NULL); both are written with `settings.update` and wait for the synced row.
import { CommandError } from '@dawwen/core';
import { createI18n, errorText } from '@dawwen/i18n';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { addressOf } from '../src/settings/content/agent-address';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

afterEach(() => jest.restoreAllMocks());

const i18nEn = createI18n({ locale: 'en' });

type Row = Record<string, unknown> & {
  address_gender: string | null;
  ai_prefs: string | null;
};

const FRESH: Row = { address_gender: null, ai_prefs: JSON.stringify({ v: 1 }) };

/** `row` undefined: the settings row has not synced yet. */
async function open(language: 'ar-EG' | 'en-US', row?: Row) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  const user_settings = row === undefined ? [] : [{ ...row, numerals: 'latn' }];
  const fake = createFakeClient({ tables: { user_settings } });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: '/settings/agent' });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
  return fake;
}

const option = (group: string, name: string) =>
  within(screen.getByTestId(group)).getByRole('radio', { name });
const choose = async (group: string, name: string) => {
  await fireEvent.press(option(group, name));
};
const wrote = (group: string, patch: Record<string, unknown>) =>
  [expect.objectContaining({ name: 'settings.update' }), { group, patch }] as const;

/** Written out, not taken from the catalogs, so a wrong entry there fails a test. */
const WORDS = {
  ar: {
    language: 'ar-EG',
    form: 'طريقة الخطاب',
    enta: '«إنت/إنتي» (غير رسمي)',
    hadretak: '«حضرتك» (رسمي)',
    gender: 'صيغة التذكير والتأنيث',
    male: 'مذكّر',
    female: 'مؤنّث',
    unset: 'من غير تحديد (صياغة محايدة)',
    waiting: 'هتبقى متاحة أول ما الإعدادات تتزامن على الجهاز ده.',
  },
  en: {
    language: 'en-US',
    form: 'Form of address',
    enta: 'Informal (“enta”)',
    hadretak: 'Formal (“hadretak”)',
    gender: 'Grammatical gender',
    male: 'Masculine',
    female: 'Feminine',
    unset: 'Not set (neutral wording)',
    waiting: 'Available once your settings have synced to this device.',
  },
} as const;

describe.each(Object.values(WORDS))('in $language', (words) => {
  test('[T0.9-15] a fresh account: «إنت», and no gender (never seeded)', async () => {
    await open(words.language, FRESH);
    expect(screen.getByText(words.form)).toBeOnTheScreen();
    expect(screen.getByText(words.gender)).toBeOnTheScreen();
    expect(option('agent-address-form', words.enta)).toBeChecked();
    expect(option('agent-address-form', words.hadretak)).not.toBeChecked();
    expect(option('agent-address-gender', words.unset)).toBeChecked();
    expect(option('agent-address-gender', words.male)).not.toBeChecked();
    expect(option('agent-address-gender', words.female)).not.toBeChecked();
    expect(screen.queryByTestId('settings-soon')).toBeNull();
  });

  test('[T0.9-15] the form is written to ai_prefs, the gender to the column', async () => {
    const fake = await open(words.language, FRESH);
    await choose('agent-address-form', words.hadretak);
    expect(fake.client.write).toHaveBeenCalledWith(
      ...wrote('ai_prefs', { address_form: 'hadretak' }),
    );
    await choose('agent-address-gender', words.female);
    expect(fake.client.write).toHaveBeenCalledWith(...wrote('general', { address_gender: 'f' }));
    await choose('agent-address-gender', words.male);
    expect(fake.client.write).toHaveBeenCalledWith(...wrote('general', { address_gender: 'm' }));
  });

  test('[T0.9-15] unset writes NULL, and the chosen row writes nothing', async () => {
    const fake = await open(words.language, {
      address_gender: 'm',
      ai_prefs: JSON.stringify({ v: 1, address_form: 'hadretak' }),
    });
    expect(option('agent-address-gender', words.male)).toBeChecked();
    expect(option('agent-address-form', words.hadretak)).toBeChecked();
    await choose('agent-address-gender', words.male);
    await choose('agent-address-form', words.hadretak);
    expect(fake.client.write).not.toHaveBeenCalled();
    await choose('agent-address-gender', words.unset);
    expect(fake.client.write).toHaveBeenCalledWith(...wrote('general', { address_gender: null }));
  });

  test('before the settings row has synced, the choices wait', async () => {
    const fake = await open(words.language);
    expect(screen.getByTestId('agent-address-waiting')).toHaveTextContent(words.waiting);
    expect(screen.queryByTestId('agent-address-form')).toBeNull();
    await act(() => {
      fake.set({ tables: { user_settings: [FRESH] } });
    });
    expect(option('agent-address-form', words.enta)).toBeChecked();
  });
});

test('[T0.9-15] the informal form reads in the gender of the account, as every gendered string of the app', async () => {
  const fake = await open('ar-EG', { ...FRESH, address_gender: 'f' });
  expect(option('agent-address-form', '«إنتي» (غير رسمي)')).toBeChecked();
  // A change that syncs in from another device changes the wording at once.
  await act(() => {
    fake.set({ tables: { user_settings: [{ ...FRESH, address_gender: 'm', numerals: 'latn' }] } });
  });
  expect(option('agent-address-form', '«إنت» (غير رسمي)')).toBeChecked();
  expect(option('agent-address-gender', 'مذكّر')).toBeChecked();
});

test('a refused write says why', async () => {
  const fake = await open('en-US', FRESH);
  jest.mocked(fake.client.write).mockRejectedValueOnce(new CommandError('E_NOT_FOUND'));
  await choose('agent-address-gender', 'Feminine');
  await waitFor(() => {
    expect(screen.getByTestId('toast')).toHaveTextContent(errorText(i18nEn, 'E_NOT_FOUND'));
  });
});

test('addressOf: a missing row, broken JSON or an unknown value reads as the defaults', () => {
  expect(addressOf(undefined)).toEqual({ form: 'enta', gender: 'unset' });
  expect(addressOf({ address_gender: 'x', ai_prefs: '{broken' })).toEqual({
    form: 'enta',
    gender: 'unset',
  });
  expect(
    addressOf({
      address_gender: 'f',
      ai_prefs: JSON.stringify({ v: 1, address_form: 'hadretak' }),
    }),
  ).toEqual({ form: 'hadretak', gender: 'female' });
  expect(addressOf({ address_gender: 'm', ai_prefs: null })).toEqual({
    form: 'enta',
    gender: 'male',
  });
});
