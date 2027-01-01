// SPDX-License-Identifier: AGPL-3.0-only
// The tag manager (E4 F4.2 Behavior 5, T4.2-09): the tags in their scopes, tenant-wide first, each with how many items
// carry it, and per tag a rename, a merge into another tag with its preview first (F4.2-AC5), and a delete. Every change
// is a `tags.*` command of core on this device, so all of it works offline, and its toast has an undo.
import {
  applyTag,
  deleteTag,
  mergeTag,
  PLACE_NAME_MAX,
  removeTag,
  restoreTag,
  tagNameSchema,
  updateTag,
} from '@dawwen/core';
import {
  Button,
  Dialog,
  EmptyState,
  ListItem,
  Menu,
  Sheet,
  Skeleton,
  SPACING,
  Text,
  TextField,
  WorkspacePill,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { type Client, recordedChanges, useUndoable } from '../shell/undoable';
import { isLiveWorkspace } from '../projects/model';
import { lookOf, WORKSPACES_QUERY, type WorkspaceRow } from '../workspaces/workspace-form';
import {
  buildTagList,
  itemsOf,
  mergePreviewOf,
  mergeTargetsOf,
  sameNameTag,
  TAG_LINKS_QUERY,
  type TagLinkRow,
  type TagRow,
  TAGS_QUERY,
  type UndoStep,
  undoStepsOf,
} from './model';

const WORDS = {
  failed: 'tags.failed',
  undo: 'tags.undo',
  undone: 'tags.undone',
  undoFailed: 'tags.undo_failed',
} as const;

/**
 * Runs the steps of an undo one after the other, each its own command. The first refusal stops the rest and is thrown:
 * the steps come in the order of `undoStepsOf`, so what ran before it left no item without a tag it had.
 */
async function runSteps(client: Client, steps: readonly UndoStep[]): Promise<void> {
  for (const step of steps) {
    if (step.command === 'tags.restore') await client.write(restoreTag, step.args);
    else if (step.command === 'tags.apply') await client.write(applyTag, step.args);
    else await client.write(removeTag, step.args);
  }
}

/**
 * The undo of a command that went through, from what it recorded; none when nothing can be undone or the record cannot be
 * read. The change itself stands either way, so a failed read must not say it failed.
 */
async function stepsOf(
  client: Client,
  commandId: string,
  command: Parameters<typeof undoStepsOf>[1],
): Promise<UndoStep[] | undefined> {
  try {
    const steps = undoStepsOf(await recordedChanges(client, commandId), command);
    return steps.length > 0 ? steps : undefined;
  } catch {
    return undefined;
  }
}

export function TagManager() {
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  return client ? <Manager /> : <Loading />;
}

type Prompt =
  | { kind: 'rename'; tag: TagRow }
  | { kind: 'choose-target'; tag: TagRow }
  | { kind: 'merge'; tag: TagRow; into: TagRow }
  | { kind: 'delete'; tag: TagRow };

function Manager() {
  const { t } = useI18n();
  const tags = useQuery<TagRow>(TAGS_QUERY);
  const links = useQuery<TagLinkRow>(TAG_LINKS_QUERY);
  const workspaces = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const { hasSynced } = useSyncStatus();
  const { run, isBusy } = useUndoable(WORDS);
  const [prompt, setPrompt] = useState<Prompt>();
  const close = () => {
    setPrompt(undefined);
  };

  const live = useMemo(() => workspaces.data.filter(isLiveWorkspace), [workspaces.data]);
  const sections = useMemo(
    () =>
      buildTagList(
        tags.data,
        links.data,
        live.map((row) => row.id),
      ),
    [tags.data, links.data, live],
  );

  // What the device has shows at once, also offline. Nothing before the first complete sync is not an empty list yet.
  if (tags.isLoading || links.isLoading || (tags.data.length === 0 && !hasSynced)) {
    return <Loading />;
  }

  const rename = (tag: TagRow, name: string) =>
    run(async (client) => {
      const before = tag.name;
      await client.write(updateTag, { id: tag.id, patch: { name } });
      return {
        message: t('tags.renamed_toast', { name }),
        undo: async (again) => {
          await again.write(updateTag, { id: tag.id, patch: { name: before } });
        },
      };
    });

  const merge = (tag: TagRow, into: TagRow) =>
    run(async (client) => {
      const command = await client.write(mergeTag, { id: tag.id, into: into.id });
      // What the merge did on this device, as it recorded it: exactly what the undo takes back.
      const steps = await stepsOf(client, command, mergeTag);
      return {
        message: t('tags.merged_toast', { from: tag.name, into: into.name }),
        ...(steps && { undo: (again: Client) => runSteps(again, steps) }),
      };
    });

  const remove = (tag: TagRow) =>
    run(async (client) => {
      const command = await client.write(deleteTag, { id: tag.id });
      const steps = await stepsOf(client, command, deleteTag);
      return {
        message: t('tags.deleted_toast', { name: tag.name }),
        ...(steps && { undo: (again: Client) => runSteps(again, steps) }),
      };
    });

  return (
    <View style={styles.page} testID="tag-manager">
      <Text color="muted">{t('tags.intro')}</Text>
      {sections.length === 0 ? (
        <EmptyState icon="tag" title={t('tags.empty')} />
      ) : (
        sections.map(({ workspaceId, tags: entries }) => {
          const workspace = live.find((row) => row.id === workspaceId);
          const key = workspaceId ?? 'all';
          return (
            <View key={key} style={styles.section} testID={`tags-${key}`}>
              <View style={styles.sectionHeading}>
                {workspace && <WorkspacePill workspace={{ name: '', ...lookOf(workspace) }} />}
                <Text variant="label" color="muted" isHeading>
                  {workspace?.name ?? t('tags.all_workspaces')}
                </Text>
              </View>
              <View role="list">
                {entries.map(({ tag, items }) => {
                  const targets = mergeTargetsOf(tags.data, tag);
                  return (
                    <View key={tag.id} role="listitem" testID={`tag-${tag.id}`}>
                      <ListItem
                        title={`#${tag.name}`}
                        subtitle={t('tags.items', { count: items })}
                        trailing={
                          <Menu
                            label={t('tags.more', { name: tag.name })}
                            items={[
                              {
                                label: t('tags.rename'),
                                icon: 'pencil',
                                isDisabled: isBusy,
                                onPress: () => {
                                  setPrompt({ kind: 'rename', tag });
                                },
                              },
                              {
                                label: t('tags.merge'),
                                icon: 'merge',
                                // A tag with no tag of its scope to go into has nothing to merge with.
                                isDisabled: isBusy || targets.length === 0,
                                onPress: () => {
                                  setPrompt({ kind: 'choose-target', tag });
                                },
                              },
                              {
                                label: t('tags.delete'),
                                icon: 'trash-2',
                                isDanger: true,
                                isDisabled: isBusy,
                                onPress: () => {
                                  setPrompt({ kind: 'delete', tag });
                                },
                              },
                            ]}
                            testID={`tag-menu-${tag.id}`}
                          />
                        }
                      />
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })
      )}

      <RenameSheet
        tag={prompt?.kind === 'rename' ? prompt.tag : undefined}
        tags={tags.data}
        isBusy={isBusy}
        onClose={close}
        onRename={async (tag, name) => {
          if (await rename(tag, name)) close();
        }}
        onMergeInstead={(tag, into) => {
          setPrompt({ kind: 'merge', tag, into });
        }}
      />

      {prompt?.kind === 'choose-target' && (
        <Dialog
          isOpen
          onClose={close}
          title={t('tags.merge_choose', { name: prompt.tag.name })}
          actions={[{ label: t('tags.cancel'), kind: 'quiet', onPress: close }]}
        >
          <View role="list" aria-label={t('tags.merge_targets')} testID="merge-targets">
            {mergeTargetsOf(tags.data, prompt.tag).map((into) => (
              <View key={into.id} role="listitem">
                <ListItem
                  title={`#${into.name}`}
                  subtitle={t('tags.items', { count: itemsOf(links.data, into.id) })}
                  onPress={() => {
                    setPrompt({ kind: 'merge', tag: prompt.tag, into });
                  }}
                  testID={`merge-into-${into.id}`}
                />
              </View>
            ))}
          </View>
        </Dialog>
      )}

      {prompt?.kind === 'merge' && (
        <MergePreview
          tag={prompt.tag}
          into={prompt.into}
          links={links.data}
          isBusy={isBusy}
          onClose={close}
          onMerge={() => {
            const { tag, into } = prompt;
            close();
            void merge(tag, into);
          }}
        />
      )}

      {prompt?.kind === 'delete' && (
        <Dialog
          isOpen
          onClose={close}
          title={t('tags.delete_title', { name: prompt.tag.name })}
          message={t('tags.delete_message', { count: itemsOf(links.data, prompt.tag.id) })}
          actions={[
            {
              label: t('tags.delete_ok'),
              kind: 'danger',
              onPress: () => {
                const { tag } = prompt;
                close();
                void remove(tag);
              },
              testID: 'tag-delete-ok',
            },
            { label: t('tags.cancel'), kind: 'quiet', onPress: close },
          ]}
        />
      )}
    </View>
  );
}

/**
 * The preview of a merge (F4.2 Behavior 5, F4.2-AC5): how many items get the kept tag, how many have both, how many
 * carry it afterwards, and that the merged one goes. A `bulk` merge, of more than five items, names the count on its
 * button (02 §5.3).
 */
function MergePreview({
  tag,
  into,
  links,
  isBusy,
  onClose,
  onMerge,
}: {
  tag: TagRow;
  into: TagRow;
  links: readonly TagLinkRow[];
  isBusy: boolean;
  onClose: () => void;
  onMerge: () => void;
}) {
  const { t } = useI18n();
  const preview = mergePreviewOf(links, tag.id, into.id);
  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={t('tags.merge_title', { from: tag.name, into: into.name })}
      actions={[
        {
          label: preview.isBulk
            ? t('tags.merge_ok_bulk', { count: preview.moving })
            : t('tags.merge_ok'),
          isBusy,
          onPress: onMerge,
          testID: 'merge-ok',
        },
        { label: t('tags.cancel'), kind: 'quiet', onPress: onClose },
      ]}
    >
      <View style={styles.preview} testID="merge-preview">
        <Text testID="merge-moving">
          {t('tags.merge_moving', { count: preview.moving, into: into.name })}
        </Text>
        {preview.already > 0 && (
          <Text color="muted" testID="merge-already">
            {t('tags.merge_already', { count: preview.already })}
          </Text>
        )}
        <Text testID="merge-total">
          {t('tags.merge_total', { count: preview.total, into: into.name })}
        </Text>
        <Text color="muted">{t('tags.merge_gone', { from: tag.name })}</Text>
      </View>
    </Dialog>
  );
}

function RenameSheet({
  tag,
  ...props
}: {
  tag: TagRow | undefined;
  tags: readonly TagRow[];
  isBusy: boolean;
  onClose: () => void;
  onRename: (tag: TagRow, name: string) => Promise<void>;
  onMergeInstead: (tag: TagRow, into: TagRow) => void;
}) {
  // A new form for each opening: nothing typed before stays in it.
  return <RenameForm key={tag?.id ?? 'none'} tag={tag} {...props} />;
}

function RenameForm({
  tag,
  tags,
  isBusy,
  onClose,
  onRename,
  onMergeInstead,
}: Parameters<typeof RenameSheet>[0]) {
  const { t } = useI18n();
  const [name, setName] = useState(tag?.name ?? '');
  const [problem, setProblem] = useState<'required' | TagRow>();

  const save = async () => {
    if (!tag) return;
    const parsed = tagNameSchema.safeParse(name);
    if (!parsed.success) {
      setProblem('required');
      return;
    }
    // Another live tag of the scope has the name after normalizeArabic: the Repo would refuse it, so offer the merge.
    const taken = sameNameTag(tags, parsed.data, tag.workspace_id, tag.id);
    if (taken) {
      setProblem(taken);
      return;
    }
    if (parsed.data === tag.name) {
      onClose();
      return;
    }
    await onRename(tag, parsed.data);
  };

  return (
    <Sheet
      isOpen={tag !== undefined}
      onClose={onClose}
      title={t('tags.rename_title', { name: tag?.name ?? '' })}
      closeLabel={t('app.close')}
      footer={
        <Button
          label={t('tags.save')}
          onPress={() => void save()}
          isBusy={isBusy}
          testID="tag-save"
        />
      }
    >
      <TextField
        label={t('tags.name')}
        value={name}
        onChangeText={(text) => {
          setName(text);
          setProblem(undefined);
        }}
        maxLength={PLACE_NAME_MAX}
        error={
          problem === undefined
            ? undefined
            : problem === 'required'
              ? t('tags.name_required')
              : t('tags.name_taken', { name: problem.name })
        }
        autoFocus
        testID="tag-name"
      />
      {tag && problem !== undefined && problem !== 'required' && (
        <Button
          label={t('tags.merge_instead', { name: problem.name })}
          kind="secondary"
          icon="merge"
          onPress={() => {
            onMergeInstead(tag, problem);
          }}
          testID="tag-merge-instead"
        />
      )}
    </Sheet>
  );
}

const SKELETON_ROWS = 3;

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('tags.loading')} role="progressbar" testID="tags-loading">
      {Array.from({ length: SKELETON_ROWS }, (_, n) => (
        <View key={n} style={styles.skeletonRow}>
          <Skeleton width="60%" />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: 'stretch', gap: SPACING.lg },
  section: { gap: SPACING.xs },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  preview: { gap: SPACING.sm },
  skeletonRow: { minHeight: 56, justifyContent: 'center', paddingHorizontal: SPACING.lg },
});
