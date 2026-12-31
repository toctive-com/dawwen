// SPDX-License-Identifier: AGPL-3.0-only
// The quick-capture sheet (E1 F1.3 "Quick-capture sheet", T1.3-01): a text area whose paragraphs each take their own
// direction, with the `#tag` and `@person` suggestions of T1.3-03 under it; the workspace pill; "افهمها" (AI) or
// "ملاحظة بس" (a plain note); the "ده كلام حد تاني" toggle; and Save, which `Mod+Enter` presses on the web and the
// desktop (Enter is a new line), and which writes through the commands of T1.3-04 (save-capture.ts). From the bottom edge on a phone, in the middle and at most 560 wide on a tablet or a
// computer (D-100). What is written lives here, above the sheet, so closing it, turning the device or resizing the
// window keeps it; drafts that outlive the app are `local_drafts` (T1.3-06).
import {
  type InlineTokens,
  type KnownTag,
  normalizeArabic,
  parseInlineTokens,
  type QuickCaptureInput,
  type QuickCaptureMode,
} from '@dawwen/core';
import {
  Badge,
  Button,
  Chip,
  IconButton,
  type KeyBinding,
  ListItem,
  matchesKeys,
  type PressedKey,
  SegmentedControl,
  Sheet,
  SPACING,
  StatusButton,
  Text,
  TextArea,
  TextField,
  useToast,
  useWindowClass,
  WorkspacePill,
} from '@dawwen/ui';
import {
  type SyncClient,
  useActiveScope,
  useQuery,
  useSyncClient,
  useSyncStatus,
} from '@dawwen/sync/client';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { lookOf, WORKSPACES_QUERY, type WorkspaceRow } from '../workspaces/workspace-list';
import { AUTOCOMPLETE_TAGS_QUERY, TokenSuggestions, useAutocompleteIndex } from './autocomplete';
import { closeQuickCapture, openQuickCapture, useIsQuickCaptureOpen } from './quick-capture-store';
import { type SaveQuickCapture, saveQuickCapture } from './save-capture';

export type { QuickCaptureMode };
export type { SaveQuickCapture };

/**
 * What Save hands on: the text as it is in the field at that moment, never a draft (F1.3 "Edge cases"). In plain mode
 * `workspaceId` is never null, because Save stays off until there is a workspace (a device that has not synced yet may
 * have none).
 */
export type QuickCapture = QuickCaptureInput;

/** `Mod+Enter` saves where there is a hardware keyboard; in the field too, where Enter alone is a new line. */
export const SAVE_KEYS: KeyBinding = { code: 'Enter', mod: true, on: ['web', 'desktop'] };

/** The desktop app runs the web build, and `SAVE_KEYS` works in both, so the web place serves for both. */
export const isSaveKeys = (event: PressedKey, isMac: boolean): boolean =>
  matchesKeys(event, SAVE_KEYS, { place: 'web', isMac });

const isMacLike = (): boolean =>
  Platform.OS === 'web' && /Mac|iPhone|iPad/.test(globalThis.navigator.platform);

/** The part of the page that `listenForSaveKeys` listens on: `document`, or a stand-in in a test. */
export type KeyTarget = Pick<Document, 'addEventListener' | 'removeEventListener'>;

/**
 * Listens for `SAVE_KEYS` on the page while the sheet is open, and returns the function that stops. It listens in the
 * capture phase: the TextInput of react-native-web stops every keydown at the root of React, so a listener on
 * `document` that waits for the key to bubble never hears `Mod+Enter` from the text area, the place it is pressed.
 */
export function listenForSaveKeys(
  target: KeyTarget,
  { isMac, onSave }: { isMac: boolean; onSave: () => void },
): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isSaveKeys(event, isMac)) return;
    event.preventDefault();
    onSave();
  };
  target.addEventListener('keydown', onKeyDown, { capture: true });
  return () => {
    target.removeEventListener('keydown', onKeyDown, { capture: true });
  };
}

/** Why Save cannot run now, for the keys, which unlike the button are never off; `undefined` when it can. */
export function whyNoSave({
  text,
  mode,
  workspaceId,
}: Pick<QuickCapture, 'text' | 'mode' | 'workspaceId'>):
  'quick_capture.save_empty' | 'quick_capture.save_no_workspace' | undefined {
  if (text.trim() === '') return 'quick_capture.save_empty';
  if (mode === 'plain' && workspaceId === null) return 'quick_capture.save_no_workspace';
  return undefined;
}

/**
 * The workspace the capture goes to. A plain note always has one: without a choice it goes to Personal, the workspace
 * that every account has (F4.1). In AI mode no choice is `null`, and the pipeline files it (F2.3).
 */
export function workspaceOf(
  mode: QuickCaptureMode,
  chosen: string | null,
  workspaces: readonly Pick<WorkspaceRow, 'id' | 'kind'>[],
): string | null {
  const isLive = chosen !== null && workspaces.some((row) => row.id === chosen);
  if (isLive) return chosen;
  if (mode === 'ai') return null;
  return (workspaces.find((row) => row.kind === 'personal') ?? workspaces[0])?.id ?? null;
}

/** The workspaces whose name holds the query, compared after the Arabic fold. */
export function matchingWorkspaces<Row extends Pick<WorkspaceRow, 'name'>>(
  workspaces: readonly Row[],
  query: string,
): Row[] {
  const folded = normalizeArabic(query.trim());
  if (folded === '') return [...workspaces];
  return workspaces.filter((row) => normalizeArabic(row.name).includes(folded));
}

/** Whether Save may run: some text, and in plain mode a workspace for the note. */
export const canSaveCapture = ({
  text,
  mode,
  workspaceId,
}: Pick<QuickCapture, 'text' | 'mode' | 'workspaceId'>): boolean =>
  whyNoSave({ text, mode, workspaceId }) === undefined;

/** Above this many workspaces the pill's list gets a search field. */
const SEARCH_FROM = 6;

interface HostProps {
  /** The writer: the commands of T1.3-04 (`saveQuickCapture`). Tests give their own. */
  save?: SaveQuickCapture | undefined;
}

/** Holds the sheet and what is written in it, for every entry point at once, once the database of the user is open. */
export function QuickCaptureHost(props: HostProps) {
  const client = useSyncClient();
  return client ? <QuickCaptureSheet client={client} {...props} /> : null;
}

function QuickCaptureSheet({
  client,
  save = saveQuickCapture,
}: HostProps & { client: SyncClient }) {
  const isOpen = useIsQuickCaptureOpen();
  const { t } = useI18n();
  const toast = useToast();
  const { connected } = useSyncStatus();
  const isCentred = useWindowClass() !== 'compact';
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [mode, setMode] = useState<QuickCaptureMode>('ai');
  const [isExternal, setIsExternal] = useState(false);
  // `undefined`: the pill follows the scope of the views (F4.1 Behavior 4) until somebody picks.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingNow = useRef(false);
  const { scope } = useActiveScope();
  const { data: workspaces } = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  // Read for the suggestions and for Save, which turns the tokens into tags and people of a plain note.
  const index = useAutocompleteIndex();
  const { data: tags } = useQuery<KnownTag>(AUTOCOMPLETE_TAGS_QUERY);
  const chosen = picked !== undefined ? picked : scope.kind === 'workspace' ? scope.id : null;
  const workspaceId = workspaceOf(mode, chosen, workspaces);
  const canSave = canSaveCapture({ text, mode, workspaceId }) && !isSaving;

  async function submit() {
    if (!canSave || isSavingNow.current) return;
    isSavingNow.current = true;
    setIsSaving(true);
    try {
      const saved = await save({ text, mode, isExternal, workspaceId }, client, { tags, index });
      // The field is read-only while it saves, so what was saved is all that it holds.
      setText('');
      setCaret(0);
      setIsExternal(false);
      setPicked(undefined);
      closeQuickCapture();
      toast.show({
        message: t(
          mode === 'plain'
            ? 'quick_capture.saved_note'
            : connected
              ? 'quick_capture.saved'
              : 'quick_capture.saved_offline',
        ),
        tone: 'success',
        // A note is undone at once, offline too: `items.create` inverts to `items.delete` (Recently deleted).
        ...(saved?.undo && {
          actions: [{ label: t('quick_capture.undo'), onPress: undoWith(saved.undo) }],
        }),
      });
    } catch {
      toast.show({ message: t('quick_capture.save_failed'), tone: 'danger' });
    } finally {
      isSavingNow.current = false;
      setIsSaving(false);
    }
  }

  const undoWith = (undo: () => Promise<unknown>) => () => {
    undo().then(
      () => {
        toast.show({ message: t('quick_capture.undone_note') });
      },
      () => {
        toast.show({ message: t('quick_capture.undo_failed'), tone: 'danger' });
      },
    );
  };

  // The button is off when Save cannot run; the keys say why, so the sheet never stays open without a word.
  const onSaveKeys = useEffectEvent(() => {
    if (isSaving) return;
    const why = whyNoSave({ text, mode, workspaceId });
    if (why) toast.show({ message: t(why) });
    else void submit();
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || !isOpen) return undefined;
    return listenForSaveKeys(document, { isMac: isMacLike(), onSave: onSaveKeys });
  }, [isOpen]);

  const hint =
    Platform.OS === 'web'
      ? t('quick_capture.save_keys', { keys: isMacLike() ? '⌘ Enter' : 'Ctrl+Enter' })
      : undefined;
  return (
    <Sheet
      isOpen={isOpen}
      onClose={closeQuickCapture}
      title={t('quick_capture.title')}
      closeLabel={t('app.close')}
      isCentred={isCentred}
      footer={
        <View style={styles.footer}>
          {hint !== undefined && (
            <Text variant="caption" color="muted" testID="quick-capture-hint">
              {hint}
            </Text>
          )}
          <Button
            label={t('quick_capture.save')}
            onPress={() => {
              void submit();
            }}
            isDisabled={!canSave}
            isBusy={isSaving}
            testID="quick-capture-save"
          />
        </View>
      }
    >
      <TextArea
        label={t('quick_capture.text')}
        placeholder={t('quick_capture.placeholder')}
        value={text}
        onChangeText={setText}
        isDisabled={isSaving}
        onSelectionChange={({ end }) => {
          setCaret(end);
        }}
        autoFocus
        testID="quick-capture-text"
      />
      <TokenSuggestions
        text={text}
        caret={caret}
        workspaceId={workspaceId}
        index={index}
        onComplete={(next) => {
          setText(next.text);
          setCaret(next.caret);
        }}
      />
      <TokenBadges tokens={parseInlineTokens(text)} />
      <WorkspaceChoice
        mode={mode}
        workspaceId={workspaceId}
        workspaces={workspaces}
        onPick={setPicked}
      />
      <SegmentedControl
        label={t('quick_capture.mode')}
        options={[
          { value: 'ai', label: t('quick_capture.mode_ai') },
          { value: 'plain', label: t('quick_capture.mode_plain') },
        ]}
        value={mode}
        onChange={setMode}
        testID="quick-capture-mode"
      />
      <View style={styles.row}>
        <Chip
          label={t('quick_capture.external')}
          isSelected={isExternal}
          onPress={() => {
            setIsExternal(!isExternal);
          }}
          testID="quick-capture-external"
        />
      </View>
    </Sheet>
  );
}

/** The live chips of the inline tokens: what the pipeline will hold to (F1.3 "Inline tokens"). */
function TokenBadges({ tokens }: { tokens: InlineTokens }) {
  const { t } = useI18n();
  const labels = [
    ...tokens.tags.map((name) => `#${name}`),
    ...tokens.people.map((handle) => `@${handle}`),
    ...(tokens.priority === null
      ? []
      : [t('quick_capture.priority', { priority: tokens.priority })]),
  ];
  if (labels.length === 0) return null;
  return (
    <View style={styles.row} testID="quick-capture-tokens">
      {labels.map((label) => (
        <Badge key={label} label={label} />
      ))}
    </View>
  );
}

/** The pill, which opens the list of workspaces; in AI mode the list starts with "دوّن يختار". */
function WorkspaceChoice({
  mode,
  workspaceId,
  workspaces,
  onPick,
}: {
  mode: QuickCaptureMode;
  workspaceId: string | null;
  workspaces: readonly WorkspaceRow[];
  onPick: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const [isChoosing, setIsChoosing] = useState(false);
  const [query, setQuery] = useState('');
  const current = workspaces.find((row) => row.id === workspaceId);
  const toggle = () => {
    setIsChoosing(!isChoosing);
    setQuery('');
  };
  const pick = (id: string | null) => {
    onPick(id);
    setIsChoosing(false);
  };
  // A plain fold of the names for now; the search of the sheet's index (`suggest` with `kind: 'workspace'`), which also
  // knows aliases and Franco, is left to T1.3-03.
  const shown = matchingWorkspaces(workspaces, query);
  return (
    <View style={styles.choice}>
      <View style={styles.row}>
        <Text variant="label">{t('quick_capture.workspace')}</Text>
        {current ? (
          <WorkspacePill
            workspace={{ name: current.name, ...lookOf(current) }}
            onPress={toggle}
            testID="quick-capture-workspace"
          />
        ) : (
          <StatusButton
            // A plain note needs a workspace: with none (nothing synced yet) the pill asks for one.
            label={t(
              mode === 'plain' ? 'quick_capture.workspace_choose' : 'quick_capture.workspace_auto',
            )}
            icon="layout-grid"
            onPress={toggle}
            testID="quick-capture-workspace"
          />
        )}
      </View>
      {isChoosing && (
        <View
          role="list"
          aria-label={t('quick_capture.workspace')}
          testID="quick-capture-workspaces"
        >
          {workspaces.length >= SEARCH_FROM && (
            <TextField
              label={t('quick_capture.workspace_search')}
              value={query}
              onChangeText={setQuery}
              testID="quick-capture-workspace-search"
            />
          )}
          {mode === 'ai' && query === '' && (
            <View role="listitem">
              <ListItem
                title={t('quick_capture.workspace_auto')}
                onPress={() => {
                  pick(null);
                }}
                testID="quick-capture-workspace-auto"
              />
            </View>
          )}
          {shown.map((row) => (
            <View key={row.id} role="listitem">
              <ListItem
                title={row.name}
                onPress={() => {
                  pick(row.id);
                }}
                testID={`quick-capture-workspace-${row.id}`}
              />
            </View>
          ))}
          {shown.length === 0 && (
            <Text color="muted">{t('quick_capture.workspace_none_found')}</Text>
          )}
        </View>
      )}
    </View>
  );
}

/** The "+" of Inbox and Today (F1.3): opens the sheet. */
export function QuickCaptureButton() {
  const { t } = useI18n();
  return (
    <IconButton
      icon="plus"
      label={t('quick_capture.open')}
      onPress={openQuickCapture}
      testID="quick-capture-open"
    />
  );
}

const styles = StyleSheet.create({
  footer: { gap: SPACING.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  choice: { gap: SPACING.sm },
});
