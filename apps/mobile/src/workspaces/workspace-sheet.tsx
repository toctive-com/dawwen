// SPDX-License-Identifier: AGPL-3.0-only
// The sheet that creates a business or edits a workspace (F4.1 "Fields"): names, colour, icon and vocabulary. It writes
// through `workspace.create` and `workspace.update` on this device, so it works offline (F4.1-AC6).
import {
  CommandError,
  createWorkspace,
  sortKeyBetween,
  updateWorkspace,
  type WorkspaceColor,
  type WorkspaceIcon,
} from '@dawwen/core';
import { errorText } from '@dawwen/i18n';
import {
  Button,
  Sheet,
  TextField,
  useToast,
  WorkspaceColorPicker,
  WorkspaceIconPicker,
} from '@dawwen/ui';
import { useSyncClient } from '@dawwen/sync/client';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { VocabularyEditor } from './vocabulary-editor';
import {
  createFieldsOf,
  draftOf,
  nameProblem,
  type NameProblem,
  NEW_DRAFT,
  patchOf,
  WORKSPACE_LIMITS,
  type WorkspaceDraft,
  type WorkspaceRow,
} from './workspace-form';

/** The message keys of the icons have no "-": `shopping-cart` is `icon_shopping_cart`. */
type IconKey<Icon extends string> = Icon extends `${infer Head}-${infer Tail}`
  ? IconKey<`${Head}_${Tail}`>
  : Icon;
const iconKey = (icon: WorkspaceIcon) => icon.replaceAll('-', '_') as IconKey<WorkspaceIcon>;

export interface WorkspaceSheetProps {
  isOpen: boolean;
  /** The workspace to edit; none for a new business. */
  workspace: WorkspaceRow | undefined;
  /** All of them, archived ones too: for names that are taken and for the place of a new one. */
  workspaces: readonly WorkspaceRow[];
  onClose: () => void;
}

export function WorkspaceSheet(props: WorkspaceSheetProps) {
  // A new form for each opening: nothing typed before stays in it.
  return <Form key={`${props.workspace?.id ?? 'new'}-${String(props.isOpen)}`} {...props} />;
}

function Form({ isOpen, workspace, workspaces, onClose }: WorkspaceSheetProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const client = useSyncClient();
  const toast = useToast();
  const [initial] = useState<WorkspaceDraft>(() => (workspace ? draftOf(workspace) : NEW_DRAFT));
  const [draft, setDraft] = useState(initial);
  const [problem, setProblem] = useState<NameProblem>();
  const [isBusy, setBusy] = useState(false);
  const change = (next: Partial<WorkspaceDraft>) => setDraft((old) => ({ ...old, ...next }));

  const save = async () => {
    const found = nameProblem(draft.name, workspaces, workspace?.id);
    if (found) {
      setProblem(found);
      return;
    }
    if (!client) return;
    setBusy(true);
    try {
      if (workspace) {
        const patch = patchOf(initial, draft);
        if (patch) await client.write(updateWorkspace, { id: workspace.id, patch });
        toast.show({ message: t('workspaces.saved_toast'), tone: 'success' });
      } else {
        const fields = createFieldsOf(draft);
        await client.write(createWorkspace, {
          id: client.newId(),
          // At the end of the list, after the archived ones too, so a restored one keeps its place.
          sort_key: sortKeyBetween(workspaces.at(-1)?.sort_key),
          ...fields,
        });
        toast.show({
          message: t('workspaces.created_toast', { name: fields.name }),
          tone: 'success',
        });
      }
      onClose();
    } catch (error) {
      // Another device made a workspace of this name, and it arrived after the check above.
      if (error instanceof CommandError && error.code === 'E_CONFLICT_NATURAL_KEY') {
        setProblem('taken');
      } else {
        const code = error instanceof CommandError ? error.code : 'E_UNKNOWN';
        toast.show({ message: errorText(i18n, code), tone: 'danger' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={t(workspace ? 'workspaces.sheet_edit' : 'workspaces.sheet_new')}
      closeLabel={t('app.close')}
      footer={
        <Button
          label={t(workspace ? 'workspaces.save' : 'workspaces.create')}
          onPress={() => void save()}
          isBusy={isBusy}
          testID="workspace-save"
        />
      }
    >
      <TextField
        label={t('workspaces.name')}
        hint={t('workspaces.name_hint')}
        value={draft.name}
        onChangeText={(name) => {
          change({ name });
          setProblem(undefined);
        }}
        maxLength={WORKSPACE_LIMITS.name}
        error={
          problem && t(problem === 'taken' ? 'workspaces.name_taken' : 'workspaces.name_required')
        }
        autoFocus={!workspace}
        testID="workspace-name"
      />
      <TextField
        label={t('workspaces.name_alt')}
        hint={t('workspaces.name_alt_hint')}
        value={draft.nameAlt}
        onChangeText={(nameAlt) => change({ nameAlt })}
        maxLength={WORKSPACE_LIMITS.name}
        testID="workspace-name-alt"
      />
      <WorkspaceColorPicker
        label={t('workspaces.color')}
        value={draft.color}
        onChange={(color) => change({ color })}
        colorLabel={(color: WorkspaceColor) => t(`workspace_colors.${color}`)}
        testID="workspace-color"
      />
      <WorkspaceIconPicker
        label={t('workspaces.icon')}
        value={draft.icon}
        color={draft.color}
        onChange={(icon) => change({ icon })}
        iconLabel={(icon) => t(`workspace_icons.${iconKey(icon)}`)}
        testID="workspace-icon"
      />
      <VocabularyEditor
        vocabulary={draft.vocabulary}
        onChange={(vocabulary) => change({ vocabulary })}
      />
    </Sheet>
  );
}
