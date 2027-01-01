// SPDX-License-Identifier: AGPL-3.0-only
// The person editor, the names screen and the call and WhatsApp buttons (E4 F4.4, T4.4-06) in Arabic and English. What
// a save sends is tested in person-form.test.ts; here the screens: fields, errors, navigation and the commands written.
import {
  createPerson,
  deletePerson,
  linkPersonWorkspace,
  unlinkPersonWorkspace,
  updatePerson,
} from '@dawwen/core';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { type AliasWriter, useAliasWriter } from '../src/people/alias-writer';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('../src/people/alias-writer', () => ({ useAliasWriter: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const HASSAN = '01900000-0000-7000-8000-0000000000a1';
const KARIM = '01900000-0000-7000-8000-0000000000a2';
const KITCHEN = '01900000-0000-7000-8000-0000000000b1';
const STUDIO = '01900000-0000-7000-8000-0000000000b2';

const TABLES = {
  people: [
    {
      id: HASSAN,
      display_name: 'حسن المخزن',
      name_alt: 'Hassan',
      relationship: 'staff',
      notes: null,
      last_interaction_at: null,
      phone_e164: '+201012345678',
      email: null,
      wa_id: null,
    },
  ],
  person_workspaces: [{ person_id: HASSAN, workspace_id: KITCHEN, role_title: 'مدير المخزن' }],
  entity_aliases: [
    { entity_id: HASSAN, alias: 'حسن المخزن', alias_norm: 'حسن المخزن', expires_at: null },
    { entity_id: HASSAN, alias: 'Hassan', alias_norm: 'hasan', expires_at: null },
    { entity_id: HASSAN, alias: 'الواد حسن', alias_norm: 'حسن', expires_at: null },
  ],
  workspaces: [
    {
      id: 'w-personal',
      name: 'شخصي',
      kind: 'personal',
      color: 'green',
      icon: 'user',
      archived_at: null,
    },
    {
      id: KITCHEN,
      name: 'مطبخ تجريبي',
      kind: 'business',
      color: 'orange',
      icon: 'utensils',
      archived_at: null,
    },
    {
      id: STUDIO,
      name: 'Example Studio',
      kind: 'business',
      color: 'blue',
      icon: 'palette',
      archived_at: null,
    },
  ],
  items: [],
  item_people: [],
};

const WORDS = {
  'ar-EG': {
    add: 'إضافة شخص',
    edit: 'تعديل شخص',
    name: 'الاسم',
    phone: 'رقم التليفون',
    email: 'البريد الإلكتروني',
    save: 'حفظ',
    delete: 'حذف',
    required: 'الاسم مطلوب.',
    badEmail: 'البريد ده مش مكتوب صح، زي name@example.com.',
    phoneInvalid: 'الرقم ده مش صحيح. لو اتحفظ كده، هيتحط في الملاحظات.',
    phoneKept: 'الرقم ده مش صحيح، فاتحفظ في الملاحظات بدل خانة الرقم.',
    savedAs: 'هيتسجل \u2066+201012345678\u2069',
    role: 'الوظيفة في «Example Studio»',
    supplier: 'مورّد',
    deleteTitle: 'حذف «حسن المخزن»؟',
    call: 'اتصال',
    whatsapp: 'WhatsApp',
    noCalls: 'مفيش تطبيق مكالمات على الجهاز ده.',
    missing: 'الشخص ده مش موجود.',
    own: 'من الاسم',
    soon: 'إضافة الألقاب وإزالتها جاية قريب. لحد دلوقتي، الاسم التاني في «تعديل» بيتعرف عليه زي الاسم.',
    newAlias: 'اسم أو لقب جديد',
    addAlias: 'إضافة',
    exists: 'الاسم ده موجود بالفعل.',
    remove: 'إزالة «الواد حسن»',
    offline: 'إضافة الأسماء وإزالتها بتشتغل بالإنترنت بس.',
  },
  'en-US': {
    add: 'Add a person',
    edit: 'Edit person',
    name: 'Name',
    phone: 'Phone number',
    email: 'Email',
    save: 'Save',
    delete: 'Delete',
    required: 'A name is needed.',
    badEmail: 'This email does not look right, such as name@example.com.',
    phoneInvalid: 'This number is not valid. Saved like this, it goes into the notes.',
    phoneKept: 'This number is not valid, so it was kept in the notes instead.',
    savedAs: 'Saved as \u2066+201012345678\u2069',
    role: 'Role at “Example Studio”',
    supplier: 'Supplier',
    deleteTitle: 'Delete “حسن المخزن”?',
    call: 'Call',
    whatsapp: 'WhatsApp',
    noCalls: 'No app on this device can make calls.',
    missing: 'This person is not here.',
    own: 'From the name',
    soon: 'Adding and removing nicknames is coming soon. Until then, the other spelling in Edit is recognized like the name.',
    newAlias: 'New name or nickname',
    addAlias: 'Add',
    exists: 'This name is there already.',
    remove: 'Remove “الواد حسن”',
    offline: 'Adding and removing names needs the internet.',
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

const field = (label: string) => screen.getByLabelText(label);
const writes = () => jest.mocked(fake.client.write).mock.calls;

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  jest.mocked(useAliasWriter).mockReturnValue(undefined);
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('a new person is saved with one tap, offline too, and the page of the person opens', async () => {
    await open(language, '/people/new', { sync: { ...SYNCED, connected: false } });
    expect(screen.getByRole('heading', { name: words.add })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: words.delete })).toBeNull();
    await fireEvent.changeText(field(words.name), ' كريم الألوميتال ');
    await fireEvent.changeText(field(words.phone), '010 1234 5678');
    expect(screen.getByText(words.savedAs)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('checkbox', { name: words.supplier }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Example Studio' }));
    // The personal workspace is no business to choose.
    expect(screen.queryByRole('checkbox', { name: 'شخصي' })).toBeNull();
    await fireEvent.changeText(field(words.role), 'مورد ألوميتال');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const [command, args] = writes()[0] ?? [];
    expect(command).toBe(createPerson);
    expect(args).toEqual({
      id: expect.stringMatching(UUID) as unknown,
      display_name: 'كريم الألوميتال',
      phone_e164: '+201012345678',
      relationship: 'supplier',
      workspaces: [{ workspace_id: STUDIO, role_title: 'مورد ألوميتال' }],
    });
    const id = (args as { id: string }).id;
    await waitFor(() => expect(screen).toHavePathname(`/people/${id}`));
  });

  test('a name is required: nothing is saved without it', async () => {
    await open(language, '/people/new');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));
    expect(screen.getByText(words.required)).toBeOnTheScreen();
    await fireEvent.changeText(field(words.name), 'كريم');
    await fireEvent.changeText(field(words.email), 'karim at example');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));
    expect(screen.getByText(words.badEmail)).toBeOnTheScreen();
    expect(writes()).toHaveLength(0);
  });

  test('[F4.4-AC2] "12345" is rejected with an inline error and the person is still saved', async () => {
    await open(language, '/people/new');
    await fireEvent.changeText(field(words.name), 'كريم');
    await fireEvent.changeText(field(words.phone), '12345');
    // Checked when the field is left, not at every digit.
    expect(screen.queryByText(words.phoneInvalid)).toBeNull();
    await fireEvent(field(words.phone), 'blur');
    expect(screen.getByText(words.phoneInvalid)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: words.save }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.[1]).toEqual({
      id: expect.stringMatching(UUID) as unknown,
      display_name: 'كريم',
      relationship: 'other',
      notes: '12345',
    });
    // The editor stays with the error, now an edit of the saved person: a second save updates, it creates no other.
    expect(await screen.findByText(words.phoneKept)).toBeOnTheScreen();
    expect(screen).toHavePathname('/people/new');
    expect(screen.getByRole('heading', { name: words.edit })).toBeOnTheScreen();
    await fireEvent.changeText(field(words.phone), '01012345678');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.[0]).toBe(updatePerson);
    expect(writes()[1]?.[1]).toEqual({
      id: (writes()[0]?.[1] as { id: string }).id,
      patch: { phone_e164: '+201012345678' },
    });
  });

  test('an edit sends only what changed, then returns to the page', async () => {
    await open(language, `/people/${HASSAN}`);
    await fireEvent.press(screen.getByTestId('person-edit'));
    expect(field(words.phone)).toHaveProp('value', '+201012345678');
    expect(screen.getByRole('checkbox', { name: 'مطبخ تجريبي' })).toBeChecked();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'مطبخ تجريبي' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Example Studio' }));
    await fireEvent.changeText(field(words.name), 'حسن');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));

    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes()).toEqual([
      [updatePerson, { id: HASSAN, patch: { display_name: 'حسن' } }],
      [unlinkPersonWorkspace, { person_id: HASSAN, workspace_id: KITCHEN }],
      [linkPersonWorkspace, { person_id: HASSAN, workspace_id: STUDIO }],
    ]);
    await waitFor(() => expect(screen).toHavePathname(`/people/${HASSAN}`));
  });

  test('[F4.4 Behavior 8] delete asks first, deletes softly and returns to the list', async () => {
    await open(language, `/people/${HASSAN}/edit`);
    await fireEvent.press(screen.getByRole('button', { name: words.delete }));
    const dialog = screen.getByText(words.deleteTitle);
    expect(dialog).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('person-delete-confirm'));
    await waitFor(() => expect(writes()).toEqual([[deletePerson, { id: HASSAN }]]));
    await waitFor(() => expect(screen).toHavePathname('/people'));
  });

  test('[F4.4 Behavior 8] a deleted person has no page, editor or names: their links say they are not here', async () => {
    for (const path of ['', '/edit', '/names']) {
      await open(language, `/people/${KARIM}${path}`);
      expect(screen.getByText(words.missing)).toBeOnTheScreen();
      expect(screen.queryByTestId('person-editor')).toBeNull();
    }
    // Deleted on another device while the editor is open: the form goes, the "not here" state comes.
    await open(language, `/people/${HASSAN}/edit`);
    expect(screen.getByTestId('person-editor')).toBeOnTheScreen();
    await waitFor(() => fake.set({ tables: { people: [] } }));
    expect(await screen.findByText(words.missing)).toBeOnTheScreen();
  });

  test('Call and WhatsApp open the phone apps, and a device without one says so', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      await open(language, `/people/${HASSAN}`);
      await fireEvent.press(screen.getByRole('button', { name: words.call }));
      expect(openURL).toHaveBeenLastCalledWith('tel:+201012345678');
      await fireEvent.press(screen.getByRole('button', { name: words.whatsapp }));
      expect(openURL).toHaveBeenLastCalledWith('https://wa.me/201012345678');
      openURL.mockRejectedValueOnce(new Error('No Activity found to handle Intent'));
      await fireEvent.press(screen.getByRole('button', { name: words.call }));
      expect(await screen.findByText(words.noCalls)).toBeOnTheScreen();
    } finally {
      openURL.mockRestore();
    }
  });

  test('without a number there are no Call and WhatsApp buttons', async () => {
    await open(language, `/people/${HASSAN}`, {
      tables: { ...TABLES, people: TABLES.people.map((row) => ({ ...row, phone_e164: null })) },
    });
    expect(screen.getByTestId('person-header')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: words.call })).toBeNull();
    expect(screen.queryByRole('button', { name: words.whatsapp })).toBeNull();
  });

  test('the names screen shows the names from the name apart from the nicknames', async () => {
    await open(language, `/people/${HASSAN}/names`);
    const own = screen.getByTestId('names-own');
    expect(within(own).getByText(words.own)).toBeOnTheScreen();
    expect(within(own).getByText('حسن المخزن')).toBeOnTheScreen();
    expect(within(own).getByText('Hassan')).toBeOnTheScreen();
    const other = screen.getByTestId('names-other');
    expect(within(other).getByText('الواد حسن')).toBeOnTheScreen();
    expect(within(other).queryByText('Hassan')).toBeNull();
    // No writer for the online commands yet: the screen says so instead of offering what does not work.
    expect(screen.getByText(words.soon)).toBeOnTheScreen();
    expect(screen.queryByLabelText(words.newAlias)).toBeNull();
  });

  test('with a writer, a nickname is added and removed through it, and a known spelling is refused', async () => {
    const writer: AliasWriter = {
      add: jest.fn(() => Promise.resolve()),
      remove: jest.fn(() => Promise.resolve()),
    };
    jest.mocked(useAliasWriter).mockReturnValue(writer);
    await open(language, `/people/${HASSAN}/names`);
    await fireEvent.changeText(field(words.newAlias), 'حَسَن');
    await fireEvent.press(screen.getByRole('button', { name: words.addAlias }));
    expect(screen.getByText(words.exists)).toBeOnTheScreen();
    await fireEvent.changeText(field(words.newAlias), ' 7assan ');
    await fireEvent.press(screen.getByRole('button', { name: words.addAlias }));
    await waitFor(() => expect(writer.add).toHaveBeenCalledWith(HASSAN, '7assan'));
    await waitFor(() => expect(field(words.newAlias)).toHaveProp('value', ''));
    await fireEvent.press(screen.getByRole('button', { name: words.remove }));
    expect(writer.remove).toHaveBeenCalledWith(HASSAN, 'الواد حسن');
  });

  test('offline, names can be read but not added or removed', async () => {
    jest.mocked(useAliasWriter).mockReturnValue({
      add: jest.fn(() => Promise.resolve()),
      remove: jest.fn(() => Promise.resolve()),
    });
    await open(language, `/people/${HASSAN}/names`, { sync: { ...SYNCED, connected: false } });
    expect(screen.getByText(words.offline)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: words.addAlias })).toBeDisabled();
    expect(screen.queryByRole('button', { name: words.remove })).toBeNull();
  });
});
