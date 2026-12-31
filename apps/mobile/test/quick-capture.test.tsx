// SPDX-License-Identifier: AGPL-3.0-only
// The quick-capture sheet (E1 F1.3, T1.3-01): its entry points, its fields in Arabic and English, the workspace pill,
// the two modes, the external toggle and Save. Most tests give a fake writer; the ones of T1.3-04 let Save issue its
// commands to the fake client, in both modes, and take a note back with Undo.
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import type * as ReactModule from 'react';
import type { ComponentProps } from 'react';
import { Dimensions } from 'react-native';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/client';
import type * as QuickCaptureModule from '../src/capture/quick-capture';
import {
  canSaveCapture,
  isSaveKeys,
  type KeyTarget,
  listenForSaveKeys,
  matchingWorkspaces,
  type QuickCapture,
  whyNoSave,
  workspaceOf,
} from '../src/capture/quick-capture';
import { closeQuickCapture } from '../src/capture/quick-capture-store';
import type { SavedQuickCapture } from '../src/capture/save-capture';
import { startSync } from '../src/sync/start';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, type FakeState } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

/** The writer of T1.3-04, when a test gives it to the sheet of the app. */
const mockWiring: {
  save?: jest.Mock<Promise<SavedQuickCapture | undefined>, [QuickCapture, unknown, unknown]>;
} = {};
jest.mock('../src/capture/quick-capture', () => {
  const real = jest.requireActual<typeof QuickCaptureModule>('../src/capture/quick-capture');
  const { createElement: mockCreate } = jest.requireActual<typeof ReactModule>('react');
  return {
    ...real,
    QuickCaptureHost: (props: ComponentProps<typeof real.QuickCaptureHost>) =>
      mockCreate(real.QuickCaptureHost, { ...props, ...mockWiring }),
  };
});

const writer = (write: () => Promise<undefined>) =>
  jest.fn<Promise<SavedQuickCapture | undefined>, [QuickCapture, unknown, unknown]>(write);

type Language = 'ar-EG' | 'en-US';
const SYNCED: SyncState = { ...IDLE_SYNC_STATE, connected: true, hasSynced: true };

const WORKSPACES = [
  { id: 'w-personal', name: 'شخصي', kind: 'personal', color: 'green', icon: 'user' },
  { id: 'w-kitchen', name: 'مطبخ تجريبي', kind: 'business', color: 'orange', icon: 'utensils' },
  { id: 'w-studio', name: 'Example Studio', kind: 'business', color: 'blue', icon: 'palette' },
];
const OFFICE_TAG = '01900000-0000-7000-8000-0000000000c1';
const HASSAN = '01900000-0000-7000-8000-0000000000c2';
/** What a plain note's tokens are found in: a tag of Personal, and a person with a Franco alias. */
const NOTE_TABLES = {
  workspaces: WORKSPACES,
  tags: [
    {
      id: OFFICE_TAG,
      workspace_id: 'w-personal',
      name: 'مكتب',
      updated_at: null,
      deleted_at: null,
    },
  ],
  people: [
    {
      id: HASSAN,
      display_name: 'حسن',
      name_alt: null,
      last_interaction_at: null,
      deleted_at: null,
    },
  ],
  entity_aliases: [{ entity_type: 'person', entity_id: HASSAN, alias: '7assan', expires_at: null }],
};
const scopeOn = (id: string) => [
  { id: 'active_scope', value: JSON.stringify({ kind: 'workspace', id }) },
];

const WORDS = {
  'ar-EG': {
    open: 'كتابة سريعة',
    text: 'الفكرة',
    save: 'حفظ',
    ai: 'افهمها',
    plain: 'ملاحظة بس',
    external: 'ده كلام حد تاني',
    auto: 'دوّن يختار',
    savedNote: 'اتحفظت الملاحظة ✓',
    undo: 'تراجع',
    undone: 'الملاحظة اتشالت',
    saved: 'اتسجّل ✓',
    writeIt: 'كتابة ملاحظة',
  },
  'en-US': {
    open: 'Quick capture',
    text: 'Your thought',
    save: 'Save',
    ai: 'Understand it',
    plain: 'Just a note',
    external: "Someone else's words",
    auto: 'Dawwen decides',
    savedNote: 'Note saved ✓',
    undo: 'Undo',
    undone: 'Note removed',
    saved: 'Saved ✓',
    writeIt: 'Write a note',
  },
} as const;

let fake: ReturnType<typeof createFakeClient>;

async function open(language: Language, initialUrl = '/today', state: Partial<FakeState> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  fake = createFakeClient({ sync: SYNCED, tables: { workspaces: WORKSPACES }, ...state });
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl });
  await waitFor(() => expect(fake.client.connect).toHaveBeenCalled());
}

const sheet = () => screen.getByTestId('window');
const field = () => screen.getByTestId('quick-capture-text');
const saveButton = () => screen.getByTestId('quick-capture-save');
const isDisabled = (node: ReturnType<typeof saveButton>) =>
  (node.props as { accessibilityState?: { disabled?: boolean } }).accessibilityState?.disabled ===
  true;

async function openSheet() {
  await fireEvent.press(screen.getByTestId('quick-capture-open'));
  await waitFor(() => expect(field()).toBeOnTheScreen());
}

async function type(text: string) {
  await fireEvent.changeText(field(), text);
}

async function pressSave() {
  await act(async () => {
    await fireEvent.press(saveButton());
  });
}

const before = Dimensions.get('window');
const resize = (width: number) =>
  act(() => {
    const window = { ...before, width };
    Dimensions.set({ window, screen: window });
  });

beforeEach(() => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  delete mockWiring.save;
  // The store outlives a render; with nothing mounted any more, no `act` is needed.
  closeQuickCapture();
});
afterEach(async () => {
  await resize(before.width);
  jest.restoreAllMocks();
});

describe.each(['ar-EG', 'en-US'] as const)('in %s', (language) => {
  const words = WORDS[language];

  test('[F1.3] the "+" of Today opens the sheet with its fields, and AI mode is the default', async () => {
    await open(language);
    await openSheet();
    const inside = within(sheet());
    expect(inside.getByText(words.open)).toBeOnTheScreen();
    expect(inside.getByLabelText(words.text)).toBeOnTheScreen();
    expect(inside.getByRole('radio', { name: words.ai })).toBeChecked();
    expect(inside.getByRole('radio', { name: words.plain })).not.toBeChecked();
    expect(inside.getByText(words.external)).toBeOnTheScreen();
    // The portfolio is shown, so in AI mode Dawwen files it.
    expect(inside.getByTestId('quick-capture-workspace')).toHaveTextContent(words.auto);
  });

  test('[F1.3] the "+" of the Inbox opens the same sheet', async () => {
    await open(language, '/inbox');
    await openSheet();
    expect(within(sheet()).getByText(words.open)).toBeOnTheScreen();
  });

  test('[F1.3] the link dawwen://capture/text opens the sheet over the screen that was open', async () => {
    // A phone rewrites the link to its path first (+native-intent, tested in links.test.ts); the router opens that.
    await open(language, '/w');
    await act(() => {
      router.push('/capture/text');
    });
    await waitFor(() => expect(field()).toBeOnTheScreen());
    expect(screen).toHavePathname('/w');
  });

  test('[F1.3] the empty state of search offers to write, and that opens the sheet', async () => {
    await open(language, '/search');
    await fireEvent.press(screen.getByRole('button', { name: words.writeIt }));
    await waitFor(() => expect(field()).toBeOnTheScreen());
  });

  test('[F1.3] closing keeps the text', async () => {
    await open(language);
    await openSheet();
    await type('اشتري ورق طباعة');
    expect(isDisabled(saveButton())).toBe(false);
    await act(() => {
      closeQuickCapture();
    });
    await openSheet();
    expect(field()).toHaveProp('value', 'اشتري ورق طباعة');
  });

  test('[F1.3-AC1] AI mode saves one text capture through the command queue, offline too', async () => {
    await open(language, '/today', { sync: { ...SYNCED, connected: false } });
    await openSheet();
    await type('ana lazem a3mel follow up m3 7assan #مورّدين !1');
    await pressSave();
    expect(fake.client.write).toHaveBeenCalledTimes(1);
    expect(fake.client.write).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'capture.create' }),
      expect.objectContaining({
        source: 'app_text',
        kind: 'text',
        raw_text: 'ana lazem a3mel follow up m3 7assan #مورّدين !1',
        workspace_hint_id: null,
      }),
    );
    await waitFor(() => expect(screen.queryByTestId('quick-capture-text')).toBeNull());
  });

  test('[F1.3-AC2] plain mode saves a note with its tokens, new tags first, and Undo deletes it', async () => {
    await open(language, '/today', { tables: { ...NOTE_TABLES } });
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: words.plain }));
    await type('اشتري ورق طباعة #مكتب #ورق !2 @7assan');
    await pressSave();
    const calls = jest.mocked(fake.client.write).mock.calls;
    expect(calls.map(([command]) => command.name)).toEqual(['tags.create', 'items.create']);
    const [tag, note] = calls.map(([, args]) => args as { id: string });
    expect(tag).toMatchObject({ workspace_id: 'w-personal', name: 'ورق' });
    expect(note).toMatchObject({
      workspace_id: 'w-personal',
      type: 'note',
      title: 'اشتري ورق طباعة',
      priority: 2,
      tag_ids: [OFFICE_TAG, tag?.id],
      person_ids: [HASSAN],
    });
    const toast = within(screen.getByTestId('toast'));
    expect(toast.getByText(words.savedNote)).toBeOnTheScreen();
    await act(async () => {
      await fireEvent.press(toast.getByRole('button', { name: words.undo }));
    });
    expect(fake.client.write).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'items.delete' }),
      { id: note?.id },
    );
    await waitFor(() => expect(screen.getByTestId('toast')).toHaveTextContent(words.undone));
  });

  test('[F1.3-AC5] with the external toggle, the capture holds the text as an external part', async () => {
    await open(language);
    await openSheet();
    await fireEvent.press(screen.getByTestId('quick-capture-external'));
    await type('[12/18/26, 9:41 PM] حسن: ابعتلي الفاتورة');
    await pressSave();
    const args = jest.mocked(fake.client.write).mock.calls[0]?.[1];
    expect(args).not.toHaveProperty('raw_text');
    expect(args).toMatchObject({
      parts: [{ ix: 0, role: 'external', text: '[12/18/26, 9:41 PM] حسن: ابعتلي الفاتورة' }],
    });
  });

  test('[F1.3] AI mode hands on the text verbatim with its tokens, and the toast says it is saved', async () => {
    mockWiring.save = writer(() => Promise.resolve(undefined));
    await open(language);
    await openSheet();
    expect(isDisabled(saveButton())).toBe(true);
    await type('اشتري ورق طباعة #مكتب !2');
    await pressSave();
    expect(mockWiring.save).toHaveBeenCalledWith(
      { text: 'اشتري ورق طباعة #مكتب !2', mode: 'ai', isExternal: false, workspaceId: null },
      fake.client,
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByTestId('quick-capture-text')).toBeNull());
    expect(screen.getByTestId('toast')).toHaveTextContent(words.saved);
    // Saved text does not come back.
    await openSheet();
    expect(field()).toHaveProp('value', '');
  });
});

test('[F1.3] the pill starts on the workspace the views show', async () => {
  mockWiring.save = writer(() => Promise.resolve(undefined));
  await open('en-US', '/today', {
    tables: { workspaces: WORKSPACES, local_kv: scopeOn('w-kitchen') },
  });
  await openSheet();
  expect(screen.getByTestId('quick-capture-workspace')).toHaveTextContent('مطبخ تجريبي');
  await type('Call the supplier');
  await pressSave();
  expect(mockWiring.save).toHaveBeenCalledWith(
    expect.objectContaining({ workspaceId: 'w-kitchen' }),
    fake.client,
    expect.anything(),
  );
});

test('[F1.3] the pill picks another workspace, or lets Dawwen decide in AI mode', async () => {
  mockWiring.save = writer(() => Promise.resolve(undefined));
  await open('en-US', '/today', {
    tables: { workspaces: WORKSPACES, local_kv: scopeOn('w-kitchen') },
  });
  await openSheet();
  await fireEvent.press(screen.getByTestId('quick-capture-workspace'));
  const list = within(screen.getByTestId('quick-capture-workspaces'));
  // "Dawwen decides" and the three workspaces.
  expect(list.getAllByTestId(/^quick-capture-workspace-/)).toHaveLength(4);
  await fireEvent.press(list.getByTestId('quick-capture-workspace-w-studio'));
  expect(screen.queryByTestId('quick-capture-workspaces')).toBeNull();
  expect(screen.getByTestId('quick-capture-workspace')).toHaveTextContent('Example Studio');

  await fireEvent.press(screen.getByTestId('quick-capture-workspace'));
  await fireEvent.press(screen.getByTestId('quick-capture-workspace-auto'));
  expect(screen.getByTestId('quick-capture-workspace')).toHaveTextContent('Dawwen decides');
  await type('Ask about the rent');
  await pressSave();
  expect(mockWiring.save).toHaveBeenCalledWith(
    expect.objectContaining({ workspaceId: null }),
    fake.client,
    expect.anything(),
  );
});

test('[F1.3] a plain note goes to Personal from the portfolio, and items.create carries the external toggle', async () => {
  // The real writer: the toggle must reach the command, where the server marks the text as someone else's (§9.3).
  await open('en-US');
  await openSheet();
  await fireEvent.press(screen.getByRole('radio', { name: 'Just a note' }));
  // A note always has a workspace, so "Dawwen decides" is not offered.
  expect(screen.getByTestId('quick-capture-workspace')).toHaveTextContent('شخصي');
  await fireEvent.press(screen.getByTestId('quick-capture-workspace'));
  expect(screen.queryByTestId('quick-capture-workspace-auto')).toBeNull();
  await fireEvent.press(screen.getByTestId('quick-capture-workspace'));
  // The toggle stays in plain mode.
  await fireEvent.press(screen.getByTestId('quick-capture-external'));
  await type('Supplier said the price goes up in March');
  await pressSave();
  expect(fake.client.write).toHaveBeenCalledTimes(1);
  expect(fake.client.write).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'items.create' }),
    expect.objectContaining({
      workspace_id: 'w-personal',
      type: 'note',
      title: 'Supplier said the price goes up in March',
      external: true,
    }),
  );
  expect(screen.getByTestId('toast')).toHaveTextContent(/^Note saved ✓/);
});

test('[F1.3] offline, the toast says the capture is understood once the network is back', async () => {
  mockWiring.save = writer(() => Promise.resolve(undefined));
  await open('ar-EG', '/today', { sync: { ...SYNCED, connected: false } });
  await openSheet();
  await type('كلم حسن بكرة');
  await pressSave();
  expect(screen.getByTestId('toast')).toHaveTextContent('اتسجّل ✓ — هيتفهم أول ما النت يرجع');
});

test('a save that fails keeps the text and the sheet, and says so', async () => {
  mockWiring.save = writer(() => Promise.reject(new Error('disk full')));
  await open('en-US');
  await openSheet();
  await type('Order paper');
  await pressSave();
  expect(field()).toHaveProp('value', 'Order paper');
  expect(screen.getByTestId('toast')).toHaveTextContent(/^Not saved\. Your text is still here/);
  expect(isDisabled(saveButton())).toBe(false);
});

test('a second press while saving writes once, and the field is read-only until it is saved', async () => {
  let finish = () => undefined as void;
  mockWiring.save = writer(
    () =>
      new Promise<undefined>((resolve) => {
        finish = () => resolve(undefined);
      }),
  );
  await open('en-US');
  await openSheet();
  await type('Order paper');
  await fireEvent.press(saveButton());
  await fireEvent.press(saveButton());
  expect(field()).toHaveProp('editable', false);
  // Typing then would add to what is being saved and be saved again: the field takes no text.
  await type('Order paper and ink');
  expect(field()).toHaveProp('value', 'Order paper');
  await act(async () => {
    finish();
    await Promise.resolve();
  });
  expect(mockWiring.save).toHaveBeenCalledTimes(1);
  expect(mockWiring.save).toHaveBeenCalledWith(
    expect.objectContaining({ text: 'Order paper' }),
    fake.client,
    expect.anything(),
  );
  await openSheet();
  expect(field()).toHaveProp('value', '');
  expect(field()).toHaveProp('editable', true);
});

test('[F1.3] the inline tokens show as chips while typing', async () => {
  await open('en-US');
  await openSheet();
  await type('ana lazem a3mel follow up m3 @7assan 3ala el invoice #مورّدين !1');
  const chips = within(screen.getByTestId('quick-capture-tokens'));
  expect(chips.getByText('#مورّدين')).toBeOnTheScreen();
  expect(chips.getByText('@7assan')).toBeOnTheScreen();
  expect(chips.getByText('Priority 1')).toBeOnTheScreen();
  // An address and a number are no tokens.
  await type('mail a@b.com about invoice #1500');
  expect(screen.queryByTestId('quick-capture-tokens')).toBeNull();
});

test('[F1.3] the suggestions of T1.3-03 under the field complete the @person at the caret', async () => {
  const HASSAN = '01900000-0000-7000-8000-0000000000a1';
  await open('en-US', '/today', {
    connected: false,
    sync: { ...SYNCED, connected: false },
    tables: {
      workspaces: WORKSPACES,
      people: [
        {
          id: HASSAN,
          display_name: 'حسن',
          name_alt: null,
          last_interaction_at: null,
          deleted_at: null,
        },
      ],
      entity_aliases: [
        { entity_type: 'person', entity_id: HASSAN, alias: '7assan', expires_at: null },
      ],
    },
  });
  await openSheet();
  await type('Call @7as');
  // Nothing until the field says where the caret is.
  expect(screen.queryByTestId('token-suggestions')).toBeNull();
  await fireEvent(field(), 'selectionChange', { nativeEvent: { selection: { start: 9, end: 9 } } });
  await fireEvent.press(screen.getByTestId(`suggestion-${HASSAN}`));
  expect(field().props.value).toMatch(/^Call @حسن/);
  expect(screen.queryByTestId('token-suggestions')).toBeNull();
});

test('[F1.3] with no workspace on the device yet, a plain note asks for one and Save stays off', async () => {
  mockWiring.save = writer(() => Promise.resolve(undefined));
  await open('en-US', '/today', { tables: { workspaces: [] } });
  await openSheet();
  await type('Jot this down');
  expect(isDisabled(saveButton())).toBe(false);
  await fireEvent.press(screen.getByRole('radio', { name: 'Just a note' }));
  expect(screen.getByTestId('quick-capture-workspace')).toHaveTextContent('Choose a workspace');
  expect(isDisabled(saveButton())).toBe(true);
  await pressSave();
  expect(mockWiring.save).not.toHaveBeenCalled();
});

test('[D-100] on a tablet the sheet is a panel of at most 560 in the middle, and keeps the text when resized', async () => {
  await resize(390);
  await open('en-US');
  await openSheet();
  await type('Half a thought');
  const widest = () =>
    JSON.stringify(screen.toJSON())
      .match(/"maxWidth":(\d+)/g)
      ?.map((m) => m.slice(11)) ?? [];
  expect(widest()).toContain('640');
  await resize(800);
  expect(widest()).toContain('560');
  expect(field()).toHaveProp('value', 'Half a thought');
});

describe('pure parts', () => {
  const key = (change: Partial<Parameters<typeof isSaveKeys>[0]> = {}) => ({
    code: 'Enter',
    key: 'Enter',
    keyCode: 13,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    target: { closest: (selector: string) => (selector.includes('textarea') ? {} : null) },
    getModifierState: () => false,
    ...change,
  });

  test('[F1.3] Mod+Enter saves from inside the text area; Enter alone is a new line', () => {
    expect(isSaveKeys(key({ ctrlKey: true }), false)).toBe(true);
    expect(isSaveKeys(key({ metaKey: true }), true)).toBe(true);
    expect(isSaveKeys(key(), false)).toBe(false);
    expect(isSaveKeys(key({ shiftKey: true, ctrlKey: true }), false)).toBe(false);
    // Cmd on a Mac, not Ctrl; and not while an input method is composing a word.
    expect(isSaveKeys(key({ ctrlKey: true }), true)).toBe(false);
    expect(isSaveKeys(key({ ctrlKey: true, isComposing: true }), false)).toBe(false);
    expect(isSaveKeys(key({ ctrlKey: true, code: 'NumpadEnter' }), false)).toBe(true);
  });

  test('Save needs some text, and in plain mode a workspace', () => {
    expect(canSaveCapture({ text: 'Order paper', mode: 'ai', workspaceId: null })).toBe(true);
    expect(canSaveCapture({ text: 'Order paper', mode: 'plain', workspaceId: 'w-personal' })).toBe(
      true,
    );
    expect(canSaveCapture({ text: 'Order paper', mode: 'plain', workspaceId: null })).toBe(false);
    expect(canSaveCapture({ text: '  \n ', mode: 'ai', workspaceId: null })).toBe(false);
  });

  test('the keys tell why Save cannot run, instead of leaving the sheet open without a word', () => {
    expect(whyNoSave({ text: ' ', mode: 'ai', workspaceId: null })).toBe(
      'quick_capture.save_empty',
    );
    expect(whyNoSave({ text: 'Order paper', mode: 'plain', workspaceId: null })).toBe(
      'quick_capture.save_no_workspace',
    );
    expect(whyNoSave({ text: 'Order paper', mode: 'plain', workspaceId: 'w-personal' })).toBe(
      undefined,
    );
  });

  test('[F1.3] the page hears Mod+Enter before the text area of react-native-web stops it', () => {
    // react-native-web stops every keydown of a TextInput at the root of React: only the capture phase hears it.
    type Listener = (event: KeyboardEvent) => void;
    const added: { listener: Listener; options: unknown }[] = [];
    const removed: { listener: Listener; options: unknown }[] = [];
    const target = {
      addEventListener: (_type: string, listener: Listener, options: unknown) => {
        added.push({ listener, options });
      },
      removeEventListener: (_type: string, listener: Listener, options: unknown) => {
        removed.push({ listener, options });
      },
    } as unknown as KeyTarget;
    const onSave = jest.fn();
    const stop = listenForSaveKeys(target, { isMac: false, onSave });
    expect(added).toHaveLength(1);
    expect(added[0]?.options).toEqual({ capture: true });
    const press = (change: Partial<Parameters<typeof isSaveKeys>[0]>) => {
      const preventDefault = jest.fn();
      added[0]?.listener({ ...key(change), preventDefault } as unknown as KeyboardEvent);
      return preventDefault;
    };
    expect(press({ ctrlKey: true })).toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledTimes(1);
    // Enter alone stays a new line.
    expect(press({})).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledTimes(1);
    stop();
    expect(removed).toEqual([{ listener: added[0]?.listener, options: { capture: true } }]);
  });

  test('a plain note always has a workspace; AI mode may leave it to Dawwen', () => {
    expect(workspaceOf('ai', null, WORKSPACES)).toBeNull();
    expect(workspaceOf('plain', null, WORKSPACES)).toBe('w-personal');
    expect(workspaceOf('ai', 'w-studio', WORKSPACES)).toBe('w-studio');
    // A workspace that was archived or deleted meanwhile is no choice any more.
    expect(workspaceOf('ai', 'w-gone', WORKSPACES)).toBeNull();
    expect(workspaceOf('plain', 'w-gone', WORKSPACES)).toBe('w-personal');
    expect(workspaceOf('plain', null, [])).toBeNull();
  });

  test('the pill search folds Arabic spellings', () => {
    expect(matchingWorkspaces(WORKSPACES, 'مطبخ').map((w) => w.id)).toEqual(['w-kitchen']);
    expect(matchingWorkspaces(WORKSPACES, 'شخصى').map((w) => w.id)).toEqual(['w-personal']);
    expect(matchingWorkspaces(WORKSPACES, 'STUDIO').map((w) => w.id)).toEqual(['w-studio']);
    expect(matchingWorkspaces(WORKSPACES, ' ')).toHaveLength(3);
  });
});
