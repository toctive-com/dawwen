// SPDX-License-Identifier: AGPL-3.0-only
// The merge of two people (E4 F4.4 Behavior 6, T4.4-08) in Arabic and English, on what the device has synced: from the
// person page, the other person picked by any name, who stays and the fields side by side, the counts of what moves, the
// confirmation, one `people.merge`, and the undo from what it recorded. The rules are in people-merge-model.test.ts.
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { startSync } from '../src/sync/start';
import { items as stored, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

const HASSAN = '01900000-0000-7000-8000-0000000000a1';
const HASSAN_2 = '01900000-0000-7000-8000-0000000000a2';
const KARIM = '01900000-0000-7000-8000-0000000000a3';

const person = (id: string, fields: Record<string, string | null>) => ({
  id,
  name_alt: null,
  notes: null,
  last_interaction_at: null,
  phone_e164: null,
  email: null,
  wa_id: null,
  ...fields,
});

const TABLES = {
  people: [
    person(HASSAN, { display_name: 'حسن', relationship: 'staff' }),
    person(HASSAN_2, {
      display_name: 'حسن المخزن',
      name_alt: 'Hassan',
      relationship: 'supplier',
      phone_e164: '+201012345678',
    }),
    person(KARIM, { display_name: 'كريم الألوميتال', relationship: 'supplier' }),
  ],
  person_workspaces: [
    { person_id: HASSAN, workspace_id: 'w-kitchen', role_title: null },
    { person_id: HASSAN_2, workspace_id: 'w-kitchen', role_title: 'مدير المخزن' },
    { person_id: HASSAN_2, workspace_id: 'w-studio', role_title: null },
  ],
  entity_aliases: [
    { entity_id: HASSAN_2, alias: '7assan', alias_norm: 'حasan', source: 'user', expires_at: null },
  ],
  workspaces: [
    { id: 'w-kitchen', name: 'مطبخ تجريبي', kind: 'business', color: 'orange', icon: 'utensils' },
    { id: 'w-studio', name: 'Example Studio', kind: 'business', color: 'blue', icon: 'palette' },
  ],
  items: [],
  item_people: [
    { item_id: 'i-stock', person_id: HASSAN_2, role: 'waiting_on' },
    { item_id: 'i-invoice', person_id: HASSAN_2, role: 'waiting_on' },
    { item_id: 'i-invoice', person_id: HASSAN, role: 'mentioned' },
  ],
  memory_facts: [{ subject_id: HASSAN_2, status: 'accepted' }],
};

/** The id the fake client gives every command (test/sync-client.ts). */
const COMMAND = 'command';
const NOW = '2027-01-02T10:00:00.000Z';
const logged = (
  seq: number,
  entity_type: string,
  entity_id: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
) => ({
  id: `${COMMAND}:${String(seq)}`,
  command_id: COMMAND,
  seq,
  entity_type,
  entity_id,
  before: before === null ? null : JSON.stringify(before),
  after: JSON.stringify(after),
});

/** What `people.merge` of «حسن المخزن» into «حسن» records on this device, with the phone taken. */
const MERGE_LOG = [
  logged(1, 'item_people', 'l-stock', { deleted_at: null }, { deleted_at: NOW }),
  logged(2, 'item_people', 'n-stock', null, { item_id: 'i-stock', person_id: HASSAN }),
  logged(
    3,
    'person_workspaces',
    'w-studio-2',
    { deleted_at: null, role_title: null },
    {
      deleted_at: NOW,
    },
  ),
  logged(4, 'person_workspaces', 'w-studio-1', null, { person_id: HASSAN }),
  logged(5, 'people', HASSAN_2, { deleted_at: null }, { deleted_at: NOW }),
  logged(6, 'people', HASSAN, { phone_e164: null }, { phone_e164: '+201012345678' }),
];

const WORDS = {
  'ar-EG': {
    direction: 'rtl',
    merge: 'دمج',
    pick: 'مين نفس الشخص «حسن»؟',
    search: 'بحث في الناس',
    nobody: 'مفيش حد تاني في الناس يتدمج معاه.',
    keep: 'مين اللي يفضل',
    name: 'الاسم',
    phone: 'رقم التليفون',
    relationship: 'العلاقة',
    nameOption: (value: string) => `الاسم: ${value}`,
    staffOption: 'العلاقة: موظف',
    supplierOption: 'العلاقة: مورّد',
    moves: 'اللي هيتنقل لـ«حسن»',
    items: 'حاجتين مربوطين منهم حاجة واحدة على الاتنين أصلًا.',
    names: '3 أسماء جديدة: حسن المخزن، Hassan، 7assan',
    facts: 'معلومة واحدة',
    businesses: 'نشاط جديد واحد',
    confirmTitle: 'دمج «حسن المخزن» في «حسن»؟',
    merged: '«حسن المخزن» اتدمج في «حسن»',
    undo: 'تراجع',
    undone: 'الدمج اترجع',
    failed: 'الدمج ماتمّش، ومفيش حاجة اتغيرت.',
    cancel: 'إلغاء',
    back: 'رجوع',
  },
  'en-US': {
    direction: 'ltr',
    merge: 'Merge',
    pick: 'Who is the same person as “حسن”?',
    search: 'Search people',
    nobody: 'There is nobody else in People to merge with.',
    keep: 'Who stays',
    name: 'Name',
    phone: 'Phone number',
    relationship: 'Relationship',
    nameOption: (value: string) => `Name: ${value}`,
    staffOption: 'Relationship: Staff',
    supplierOption: 'Relationship: Supplier',
    moves: 'What moves to “حسن”',
    items: '2 linked items 1 of them is on both already.',
    names: '3 new names: حسن المخزن، Hassan، 7assan',
    facts: '1 fact',
    businesses: '1 new business',
    confirmTitle: 'Merge “حسن المخزن” into “حسن”?',
    merged: '“حسن المخزن” merged into “حسن”',
    undo: 'Undo',
    undone: 'Merge undone',
    failed: 'The merge did not go through, and nothing changed.',
    cancel: 'Cancel',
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
const isChecked = (testID: string) =>
  (screen.getByTestId(testID).props as { accessibilityState?: { checked?: boolean } })
    .accessibilityState?.checked;

/** From the page of حسن to the chooser with حسن المخزن. */
async function pickHassan2(language: Language, state: Partial<FakeState> = {}) {
  await open(language, `/people/${HASSAN}`, state);
  await fireEvent.press(screen.getByTestId('person-merge'));
  expect(screen).toHavePathname(`/people/${HASSAN}/merge`);
  await fireEvent.press(
    within(await screen.findByTestId(`merge-pick-${HASSAN_2}`)).getByRole('button'),
  );
  await screen.findByTestId('merge-chooser');
}

beforeEach(() => {
  stored.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('the person page opens the merge, which lists everybody else, found by any name', async () => {
    await open(language, `/people/${HASSAN}`);
    await fireEvent.press(screen.getByRole('button', { name: words.merge }));
    expect(await screen.findByText(words.pick)).toBeOnTheScreen();
    expect(direction()).toBe(words.direction);
    const list = within(screen.getByTestId('merge-candidates'));
    expect(list.queryByTestId(`merge-pick-${HASSAN}`)).toBeNull();
    expect(list.getByTestId(`merge-pick-${HASSAN_2}`)).toBeOnTheScreen();
    expect(list.getByTestId(`merge-pick-${KARIM}`)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('merge-search'), '7assan');
    expect(list.queryByTestId(`merge-pick-${KARIM}`)).toBeNull();
    expect(list.getByTestId(`merge-pick-${HASSAN_2}`)).toBeOnTheScreen();
  });

  test('with nobody else, the merge says so', async () => {
    await open(language, `/people/${HASSAN}/merge`, {
      tables: { ...TABLES, people: TABLES.people.slice(0, 1) },
    });
    expect(await screen.findByText(words.nobody)).toBeOnTheScreen();
  });

  test('the two stand side by side: who stays, the fields that differ, and what moves', async () => {
    await pickHassan2(language);
    const keep = screen.getByTestId('merge-keep');
    expect(keep).toHaveProp('aria-label', words.keep);
    expect(within(keep).getAllByRole('radio')).toHaveLength(2);
    expect(isChecked(`merge-keep-${HASSAN}`)).toBe(true);
    expect(isChecked(`merge-keep-${HASSAN_2}`)).toBe(false);

    // The name and the relationship differ; the other spelling and the phone only the other has, so they are taken
    // unless changed.
    expect(screen.getByTestId('merge-field-display_name')).toHaveProp('aria-label', words.name);
    expect(screen.getByTestId('merge-field-relationship')).toHaveProp(
      'aria-label',
      words.relationship,
    );
    expect(screen.getByRole('radio', { name: words.nameOption('حسن') })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: words.staffOption })).toBeOnTheScreen();
    expect(isChecked(`merge-field-display_name-${HASSAN}`)).toBe(true);
    expect(isChecked(`merge-field-phone_e164-${HASSAN_2}`)).toBe(true);
    expect(isChecked(`merge-field-name_alt-${HASSAN_2}`)).toBe(true);
    expect(screen.queryByTestId('merge-field-email')).toBeNull();

    expect(screen.getByRole('heading', { name: words.moves })).toBeOnTheScreen();
    expect(screen.getByTestId('merge-items')).toHaveTextContent(words.items);
    expect(screen.getByTestId('merge-names')).toHaveTextContent(words.names);
    expect(screen.getByTestId('merge-facts')).toHaveTextContent(words.facts);
    expect(screen.getByTestId('merge-businesses')).toHaveTextContent(words.businesses);
    expect(writes()).toEqual([]);
  });

  test('[F4.4-AC3] the merge asks first, is one people.merge with the chosen fields, and one undo takes it back', async () => {
    await pickHassan2(language, { tables: { ...TABLES, local_action_log: MERGE_LOG } });
    await fireEvent.press(screen.getByRole('radio', { name: words.supplierOption }));
    expect(isChecked(`merge-field-relationship-${HASSAN_2}`)).toBe(true);

    await fireEvent.press(screen.getByTestId('merge-start'));
    expect(await screen.findByText(words.confirmTitle)).toBeOnTheScreen();
    expect(writes()).toEqual([]);
    await fireEvent.press(screen.getByTestId('merge-confirm'));
    await waitFor(() =>
      expect(writes()).toEqual([
        [
          'people.merge',
          {
            into: HASSAN,
            ids: [HASSAN_2],
            patch: { name_alt: 'Hassan', phone_e164: '+201012345678', relationship: 'supplier' },
          },
        ],
      ]),
    );
    // Back on the page of the one that stays, with the toast and its undo.
    await waitFor(() => expect(screen).toHavePathname(`/people/${HASSAN}`));
    const toast = within(await screen.findByTestId('toast'));
    expect(toast.getByText(words.merged)).toBeOnTheScreen();
    await fireEvent.press(toast.getByRole('button', { name: words.undo }));
    await waitFor(() => expect(writes()).toHaveLength(6));
    expect(writes().slice(1)).toEqual([
      [
        'people.unmerge',
        { id: HASSAN_2, restore_into: { id: HASSAN, patch: { phone_e164: null } } },
      ],
      ['people.unlinkWorkspace', { link_id: 'w-studio-1', if_people_live: [HASSAN_2] }],
      [
        'people.linkWorkspace',
        { link_id: 'w-studio-2', role_title: null, if_people_live: [HASSAN_2] },
      ],
      ['people.removeItemLinks', { link_ids: ['n-stock'], if_people_live: [HASSAN_2] }],
      ['people.relinkItem', { link_id: 'l-stock', if_people_live: [HASSAN_2] }],
    ]);
    expect(await screen.findByText(words.undone)).toBeOnTheScreen();
  });

  test('the other one can stay instead, keeping its own fields by default', async () => {
    await pickHassan2(language);
    await fireEvent.press(screen.getByTestId(`merge-keep-${HASSAN_2}`));
    expect(isChecked(`merge-keep-${HASSAN_2}`)).toBe(true);
    // حسن has no phone: nothing to choose there now.
    expect(screen.queryByTestId('merge-field-phone_e164')).toBeNull();
    expect(isChecked(`merge-field-display_name-${HASSAN_2}`)).toBe(true);
    await fireEvent.press(screen.getByTestId('merge-start'));
    await fireEvent.press(await screen.findByTestId('merge-confirm'));
    await waitFor(() =>
      expect(writes()).toEqual([['people.merge', { into: HASSAN_2, ids: [HASSAN] }]]),
    );
    await waitFor(() => expect(screen).toHavePathname(`/people/${HASSAN_2}`));
    // The page of the one that went is no longer under it: Back goes to People.
    await fireEvent.press(screen.getByRole('button', { name: words.back }));
    expect(screen).toHavePathname('/people');
  });

  test('cancel writes nothing, and a refusal says so and stays', async () => {
    await pickHassan2(language);
    await fireEvent.press(screen.getByTestId('merge-start'));
    await fireEvent.press(await screen.findByRole('button', { name: words.cancel }));
    expect(writes()).toEqual([]);

    jest.mocked(fake.client.write).mockRejectedValueOnce(new Error('refused'));
    await fireEvent.press(screen.getByTestId('merge-start'));
    await fireEvent.press(await screen.findByTestId('merge-confirm'));
    expect(await screen.findByText(words.failed)).toBeOnTheScreen();
    expect(screen).toHavePathname(`/people/${HASSAN}/merge`);
  });
});

test('a link to the merge of somebody this device does not have says so', async () => {
  await open('en-US', '/people/01900000-0000-7000-8000-0000000000ff/merge');
  expect(await screen.findByText('This person is not here.')).toBeOnTheScreen();
});
