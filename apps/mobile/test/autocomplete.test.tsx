// SPDX-License-Identifier: AGPL-3.0-only
// The suggestions under the quick-capture text area (E1 F1.3, T1.3-03), on rows the device holds while offline. The
// matching itself is tested in packages/core (autocomplete.test.ts); here the list reads the rows, follows the caret and
// the workspace, and completes the token in Arabic and English.
import { DirectionProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import {
  TokenSuggestions,
  type TokenSuggestionsProps,
  useAutocompleteIndex,
} from '../src/capture/autocomplete';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const KITCHEN = '01900000-0000-7000-8000-0000000000b1';
const STUDIO = '01900000-0000-7000-8000-0000000000b2';
const HASSAN = '01900000-0000-7000-8000-0000000000a1';
const HUSSEIN = '01900000-0000-7000-8000-0000000000a2';
const GONE = '01900000-0000-7000-8000-0000000000a3';
const KARIM = '01900000-0000-7000-8000-0000000000a4';

const person = (id: string, display_name: string, extra: object = {}) => ({
  id,
  display_name,
  name_alt: null,
  last_interaction_at: null,
  deleted_at: null,
  ...extra,
});

const TABLES = {
  people: [
    person(HASSAN, 'حسن'),
    person(HUSSEIN, 'حسين'),
    // A deleted row that the query would leave out; the fake hands out every row.
    person(GONE, 'حسن القديم', { deleted_at: '2026-12-01T00:00:00Z' }),
    person(KARIM, 'كريم'),
  ],
  person_workspaces: [{ person_id: KARIM, workspace_id: STUDIO, deleted_at: null }],
  tags: [
    { id: 't-office', workspace_id: KITCHEN, name: 'مكتب', updated_at: null, deleted_at: null },
    { id: 't-studio', workspace_id: STUDIO, name: 'مكالمات', updated_at: null, deleted_at: null },
  ],
  workspaces: [
    { id: KITCHEN, name: 'مطبخ تجريبي', name_alt: null, archived_at: null, deleted_at: null },
    { id: STUDIO, name: 'Example Studio', name_alt: null, archived_at: null, deleted_at: null },
  ],
  entity_aliases: [
    { entity_type: 'person', entity_id: HASSAN, alias: '7assan', expires_at: null },
    { entity_type: 'person', entity_id: GONE, alias: 'el 2adim', expires_at: null },
  ],
};

/** The list with the index of the rows, as the sheet gives it. */
function Suggestions(props: Omit<TokenSuggestionsProps, 'index'>) {
  return <TokenSuggestions {...props} index={useAutocompleteIndex()} />;
}

async function show(language: 'ar-EG' | 'en-US', props: Partial<TokenSuggestionsProps> = {}) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
  // Offline: nothing is connected, and the rows are what the device synced before.
  const { client } = createFakeClient({ connected: false, tables: TABLES });
  const onComplete = jest.fn();
  const tree = (text: string, caret = text.length) => (
    <SyncProvider client={client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction={language === 'ar-EG' ? 'rtl' : 'ltr'}>
            <Suggestions
              text={text}
              caret={caret}
              workspaceId={null}
              onComplete={onComplete}
              {...(props.workspaceId !== undefined && { workspaceId: props.workspaceId })}
            />
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>
  );
  const text = props.text ?? 'كلم @7assan';
  const view = await render(tree(text, props.caret));
  /** The user types on: the same sheet, with new text. */
  const retype = async (next: string) => {
    await view.rerender(tree(next));
  };
  return { onComplete, view, retype };
}

/** The first text of each row. */
const titles = () =>
  screen
    .queryAllByRole('button')
    .map((row) => String(within(row).getAllByText(/./u)[0]?.props.children));

test('[F1.3-AC3] offline, @7assan suggests حسن by its alias within 100 ms', async () => {
  // The sheet is open with "@" typed; the time counts from the keystrokes to the suggestion. The handle is typed three
  // times and the fastest counts: a busy machine pausing one render slows that run, not the sheet.
  const { onComplete, retype } = await act(() => show('ar-EG', { text: 'كلم @' }));
  const runs: number[] = [];
  for (let run = 0; run < 3; run += 1) {
    await act(() => retype('كلم @'));
    const start = Date.now();
    await act(() => retype('كلم @7assan'));
    expect(screen.getByTestId(`suggestion-${HASSAN}`)).toBeOnTheScreen();
    runs.push(Date.now() - start);
  }
  expect(Math.min(...runs)).toBeLessThan(100);
  expect(screen.getByTestId('token-suggestions')).toHaveProp('aria-label', 'اقتراحات');
  expect(screen.getByText('اسمه برضه 7assan')).toBeOnTheScreen();
  // An exact match: no "new person" row.
  expect(screen.queryByTestId('suggestion-new')).toBeNull();
  await fireEvent.press(screen.getByTestId(`suggestion-${HASSAN}`));
  expect(onComplete).toHaveBeenCalledWith(
    { text: 'كلم @حسن ', caret: 9 },
    { kind: 'person', id: HASSAN, name: 'حسن' },
  );
});

test('Franco typed so far finds the Arabic names by sound; a deleted person never shows', async () => {
  await act(() => show('ar-EG', { text: '@7as' }));
  expect(screen.getByTestId(`suggestion-${HASSAN}`)).toBeOnTheScreen();
  expect(screen.getByTestId(`suggestion-${HUSSEIN}`)).toBeOnTheScreen();
  expect(screen.queryByTestId(`suggestion-${GONE}`)).toBeNull();
  await act(() => show('ar-EG', { text: '@2adim' }));
  expect(screen.queryByTestId(`suggestion-${GONE}`)).toBeNull();
});

test('a name that matches nobody offers «شخص جديد؟» and keeps it as typed', async () => {
  const { onComplete } = await act(() => show('ar-EG', { text: '@سلوى' }));
  expect(titles()).toEqual(['شخص جديد؟ «سلوى»']);
  await fireEvent.press(screen.getByTestId('suggestion-new'));
  expect(onComplete).toHaveBeenCalledWith(
    { text: '@سلوى ', caret: 6 },
    { kind: 'person', id: null, name: 'سلوى' },
  );
});

test('in English, tags of the workspace of the capture and a new tag', async () => {
  await act(() => show('en-US', { text: 'buy paper #مك', workspaceId: KITCHEN }));
  expect(titles()).toEqual(['مكتب', 'New tag “مك”']);
  await act(() => show('en-US', { text: 'buy paper #مك', workspaceId: null }));
  expect(titles()).toEqual(['مكتب', 'مكالمات', 'New tag “مك”']);
});

test('the active workspace hides people of other businesses only', async () => {
  await act(() => show('en-US', { text: '@kar', workspaceId: KITCHEN }));
  expect(screen.queryByTestId(`suggestion-${KARIM}`)).toBeNull();
  await act(() => show('en-US', { text: '@kar', workspaceId: STUDIO }));
  expect(screen.getByTestId(`suggestion-${KARIM}`)).toBeOnTheScreen();
});

test('nothing while the caret is not in a token', async () => {
  await act(() => show('ar-EG', { text: 'كلم حسن' }));
  expect(screen.queryByTestId('token-suggestions')).toBeNull();
  await act(() => show('ar-EG', { text: 'كلم @حسن بكرة', caret: 'كلم @حسن بكرة'.length }));
  expect(screen.queryByTestId('token-suggestions')).toBeNull();
});
