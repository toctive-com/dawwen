// SPDX-License-Identifier: AGPL-3.0-only
// The Facts section of the person page (E4 F4.4 Behavior 5, T4.4-15) in Arabic and English: accepted facts with edit and
// delete, F3.6 suggestions with «احفظ»/«لأ» that never include a health, religion or political fact (the filter test
// shared with F3.6, F4.4-AC8), and sensitive facts added only after a confirm tap (D-090). The writer is a stand-in:
// the app has none until the online command route exists (src/people/fact-writer.ts).
import { suggestableFacts } from '@dawwen/core';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import { type FactWriter, useFactWriter } from '../src/people/fact-writer';
import { factGroups, type FactRow } from '../src/people/facts';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('../src/people/fact-writer', () => ({ useFactWriter: jest.fn() }));

type Language = 'ar-EG' | 'en-US';
const ONLINE: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };
const OFFLINE: SyncState = { ...IDLE_SYNC_STATE, connected: false, hasSynced: true };

const HASSAN = '01900000-0000-7000-8000-0000000000a1';
const KARIM = '01900000-0000-7000-8000-0000000000a2';

const fact = (n: number, text: string, status: string, subject = HASSAN): FactRow => ({
  id: `01900000-0000-7000-8000-0000000fac${String(n).padStart(2, '0')}`,
  subject_type: 'person',
  subject_id: subject,
  fact: text,
  status,
  created_at: `2026-12-${String(n).padStart(2, '0')}T10:00:00.000Z`,
});

const EMAIL = fact(1, 'بيفضّل التواصل على الإيميل', 'accepted');
const COFFEE = fact(2, 'بيشرب القهوة سادة', 'accepted');
const EXAMS = fact(3, 'ابنه عنده امتحانات الأسبوع ده', 'suggested');
const WHATSAPP = fact(4, 'prefers WhatsApp to calls', 'suggested');
// Suggestions that the F3.6 writer should have dropped: the page drops them again.
const HEALTH = fact(5, 'عنده سكر ومش بياكل حلويات', 'suggested');
const RELIGION = fact(6, 'بيروح الكنيسة كل حد', 'suggested');
const POLITICS = fact(7, 'إخواني', 'suggested');
const KARIMS = fact(8, 'بيحب الشاي', 'accepted', KARIM);
const FACTS = [EMAIL, COFFEE, EXAMS, WHATSAPP, HEALTH, RELIGION, POLITICS, KARIMS];

const SENSITIVE = {
  id: '01900000-0000-7000-8000-0000000fac99',
  fact: 'عنده ضغط',
  ai_use_allowed: false,
};

const TABLES = {
  people: [
    {
      id: HASSAN,
      display_name: 'حسن المخزن',
      name_alt: null,
      relationship: 'staff',
      notes: null,
      last_interaction_at: null,
      phone_e164: null,
      email: null,
      wa_id: null,
    },
  ],
  person_workspaces: [],
  entity_aliases: [],
  workspaces: [],
  items: [],
  item_people: [],
  memory_facts: FACTS.map((row) => ({ ...row })),
};

const WORDS = {
  'ar-EG': {
    facts: 'معلومات عنه',
    suggested: 'اقتراحات: أحفظها؟',
    keep: 'احفظ',
    no: 'لأ',
    edit: (f: string) => `تعديل «${f}»`,
    remove: (f: string) => `مسح «${f}»`,
    deleteConfirm: 'امسحها',
    save: 'حفظ',
    cancel: 'إلغاء',
    field: 'المعلومة',
    sensitiveGroup: 'معلومات حساسة',
    marker: 'حساسة',
    addSensitive: 'ضيف معلومة حساسة',
    sensitiveField: 'المعلومة الحساسة',
    confirmTitle: 'أحفظ المعلومة دي؟ دي معلومة حساسة',
    confirmSave: 'أيوه، احفظها',
    savedSensitive: 'اتحفظت كمعلومة حساسة، مخفية عن الـAI ✓',
    unmark: 'مش حساسة',
    unmarkConfirm: 'أيوه، مش حساسة',
    soon: 'قبول الاقتراحات وتعديل المعلومات جاي قريب.',
    offline: 'حفظ المعلومات وتعديلها بيشتغل بالإنترنت بس.',
  },
  'en-US': {
    facts: 'Facts',
    suggested: 'Suggestions: keep them?',
    keep: 'Keep',
    no: 'No',
    edit: (f: string) => `Edit “${f}”`,
    remove: (f: string) => `Delete “${f}”`,
    deleteConfirm: 'Delete',
    save: 'Save',
    cancel: 'Cancel',
    field: 'Fact',
    sensitiveGroup: 'Sensitive facts',
    marker: 'Sensitive',
    addSensitive: 'Add a sensitive fact',
    sensitiveField: 'Sensitive fact',
    confirmTitle: 'Save this? It is a sensitive fact',
    confirmSave: 'Yes, save it',
    savedSensitive: 'Saved as a sensitive fact, hidden from the AI ✓',
    unmark: 'Not sensitive',
    unmarkConfirm: 'Yes, not sensitive',
    soon: 'Keeping suggestions and editing facts is coming soon.',
    offline: 'Saving and editing facts needs the internet.',
  },
} as const;
const LANGUAGES = Object.keys(WORDS) as Language[];

function standIn(): jest.Mocked<FactWriter> {
  return {
    accept: jest.fn((_id: string) => Promise.resolve()),
    dismiss: jest.fn((_id: string) => Promise.resolve()),
    edit: jest.fn((_id: string, _fact: string) => Promise.resolve()),
    unmark: jest.fn((_id: string) => Promise.resolve()),
    forget: jest.fn((_id: string) => Promise.resolve()),
    addSensitive: jest.fn((_personId: string, _fact: string) => Promise.resolve()),
    sensitiveFacts: jest.fn((_personId: string) => Promise.resolve([SENSITIVE])),
  };
}

async function open(language: Language, writer?: FactWriter, sync: SyncState = ONLINE) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  jest.mocked(useFactWriter).mockReturnValue(writer);
  const fake = createFakeClient({ sync, tables: TABLES });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: `/people/${HASSAN}` });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
  return screen.findByTestId('section-facts');
}

const factIds = (group: string) =>
  within(screen.getByTestId(group))
    .queryAllByTestId(/^fact-[0-9a-f-]+$/)
    .map((row) => (row.props as { testID: string }).testID.replace('fact-', ''));

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
});

describe('[F4.4-AC8] the filter of fact suggestions, shared with F3.6 (D-052)', () => {
  test('the page shows exactly the suggestions that the core filter keeps', () => {
    const shown = factGroups(FACTS, HASSAN).suggested.map(({ id }) => id);
    const kept = suggestableFacts(
      FACTS.filter((f) => f.status === 'suggested' && f.subject_id === HASSAN),
    );
    expect(shown.sort()).toEqual(kept.map(({ id }) => id).sort());
    expect(shown).not.toEqual(expect.arrayContaining([HEALTH.id]));
    for (const dropped of [HEALTH, RELIGION, POLITICS]) expect(shown).not.toContain(dropped.id);
  });

  test('accepted facts are the person’s own, oldest first; suggestions newest first', () => {
    const groups = factGroups(FACTS, HASSAN);
    expect(groups.accepted.map(({ id }) => id)).toEqual([EMAIL.id, COFFEE.id]);
    expect(groups.suggested.map(({ id }) => id)).toEqual([WHATSAPP.id, EXAMS.id]);
  });
});

describe.each(LANGUAGES)('in %s', (language) => {
  const words = WORDS[language];

  test('without a writer: the synced facts, no sensitive suggestion, no controls, and a note', async () => {
    const section = await open(language);
    expect(within(section).getByRole('heading', { name: words.facts })).toBeOnTheScreen();
    expect(within(section).getByText(words.suggested)).toBeOnTheScreen();
    expect(factIds('facts-suggested')).toEqual([WHATSAPP.id, EXAMS.id]);
    expect(factIds('facts-accepted')).toEqual([EMAIL.id, COFFEE.id]);
    for (const hidden of [HEALTH, RELIGION, POLITICS, KARIMS]) {
      expect(within(section).queryByText(hidden.fact)).toBeNull();
    }
    expect(within(section).queryByRole('button', { name: words.keep })).toBeNull();
    expect(within(section).queryByRole('button', { name: words.edit(EMAIL.fact) })).toBeNull();
    expect(within(section).getByText(words.soon)).toBeOnTheScreen();
  });

  test('«احفظ» and «لأ» decide a suggestion through the writer', async () => {
    const writer = standIn();
    await open(language, writer);
    const exams = screen.getByTestId(`fact-${EXAMS.id}`);
    await fireEvent.press(within(exams).getByRole('button', { name: words.keep }));
    expect(writer.accept).toHaveBeenCalledWith(EXAMS.id);
    const whatsapp = screen.getByTestId(`fact-${WHATSAPP.id}`);
    await fireEvent.press(within(whatsapp).getByRole('button', { name: words.no }));
    expect(writer.dismiss).toHaveBeenCalledWith(WHATSAPP.id);
  });

  test('an accepted fact is edited; an empty text is refused before the server', async () => {
    const writer = standIn();
    await open(language, writer);
    await fireEvent.press(screen.getByRole('button', { name: words.edit(EMAIL.fact) }));
    const field = screen.getByLabelText(words.field);
    await fireEvent.changeText(field, '   ');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));
    expect(writer.edit).not.toHaveBeenCalled();
    await fireEvent.changeText(field, '  بيفضّل الواتساب  ');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));
    expect(writer.edit).toHaveBeenCalledWith(EMAIL.id, 'بيفضّل الواتساب');
  });

  test('[D-090] an edit that names health is saved without an error, as a sensitive fact', async () => {
    const writer = standIn();
    await open(language, writer);
    await waitFor(() => expect(writer.sensitiveFacts).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByRole('button', { name: words.edit(EMAIL.fact) }));
    await fireEvent.changeText(screen.getByLabelText(words.field), 'بيروح الجامع كل يوم');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));
    expect(writer.edit).toHaveBeenCalledWith(EMAIL.id, 'بيروح الجامع كل يوم');
    expect(await screen.findByText(words.savedSensitive)).toBeOnTheScreen();
    // The sensitive group is read again, where the fact now is.
    expect(writer.sensitiveFacts).toHaveBeenCalledTimes(2);
  });

  test('"not sensitive" asks first, then unmarks the fact', async () => {
    const writer = standIn();
    await open(language, writer);
    const row = await screen.findByTestId(`fact-${SENSITIVE.id}`);
    await fireEvent.press(within(row).getByRole('button', { name: words.unmark }));
    expect(writer.unmark).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: words.unmarkConfirm }));
    expect(writer.unmark).toHaveBeenCalledWith(SENSITIVE.id);
  });

  test('delete asks first, then forgets the fact', async () => {
    const writer = standIn();
    await open(language, writer);
    await fireEvent.press(screen.getByRole('button', { name: words.remove(COFFEE.fact) }));
    expect(writer.forget).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(`fact-delete-confirm-${COFFEE.id}`));
    expect(writer.forget).toHaveBeenCalledWith(COFFEE.id);
  });

  test('[D-090] sensitive facts come from the server, in their own labelled group', async () => {
    const writer = standIn();
    await open(language, writer);
    const group = await screen.findByTestId('facts-sensitive');
    expect(writer.sensitiveFacts).toHaveBeenCalledWith(HASSAN);
    expect(within(group).getByText(words.sensitiveGroup)).toBeOnTheScreen();
    const row = within(group).getByTestId(`fact-${SENSITIVE.id}`);
    expect(within(row).getByText(SENSITIVE.fact)).toBeOnTheScreen();
    expect(within(row).getByText(words.marker)).toBeOnTheScreen();
    // Editing a sensitive fact keeps it sensitive: its text may name health.
    await fireEvent.press(within(row).getByRole('button', { name: words.edit(SENSITIVE.fact) }));
    await fireEvent.changeText(screen.getByLabelText(words.field), 'عنده ضغط وسكر');
    await fireEvent.press(screen.getByRole('button', { name: words.save }));
    expect(writer.edit).toHaveBeenCalledWith(SENSITIVE.id, 'عنده ضغط وسكر');
  });

  test('[F4.4-AC8] [D-090] a typed sensitive fact is stored only after the confirm tap', async () => {
    const writer = standIn();
    await open(language, writer);
    await fireEvent.press(screen.getByRole('button', { name: words.addSensitive }));
    await fireEvent.changeText(screen.getByLabelText(words.sensitiveField), 'عنده سكر');
    await fireEvent.press(screen.getByTestId('facts-sensitive-save'));
    expect(screen.getByText(words.confirmTitle)).toBeOnTheScreen();
    // Cancelling the question stores nothing.
    await fireEvent.press(screen.getAllByRole('button', { name: words.cancel }).at(-1)!);
    expect(writer.addSensitive).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('facts-sensitive-save'));
    await fireEvent.press(screen.getByRole('button', { name: words.confirmSave }));
    expect(writer.addSensitive).toHaveBeenCalledWith(HASSAN, 'عنده سكر');
    await act(() => Promise.resolve());
    // The group is read again after the change.
    expect(writer.sensitiveFacts).toHaveBeenCalledTimes(2);
  });

  test('offline, the facts stay but every control waits for the internet', async () => {
    const writer = standIn();
    const section = await open(language, writer, OFFLINE);
    expect(factIds('facts-accepted')).toEqual([EMAIL.id, COFFEE.id]);
    expect(within(section).queryByRole('button', { name: words.keep })).toBeNull();
    expect(within(section).queryByRole('button', { name: words.addSensitive })).toBeNull();
    expect(within(section).getByText(words.offline)).toBeOnTheScreen();
    expect(writer.sensitiveFacts).not.toHaveBeenCalled();
  });
});
