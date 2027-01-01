// SPDX-License-Identifier: AGPL-3.0-only
// The group manager of a workspace (E4 F4.2 Behavior 2, T4.2-09): its project groups in their order, to create, rename,
// move up or down and delete (which ungroups the projects and never deletes them), and the group of each project. Every
// change is a `project_group.*` or `project.regroup` command of core on this device, so all of it works offline, and
// its toast has an undo.
import {
  createProjectGroup,
  deleteProjectGroup,
  PLACE_NAME_MAX,
  regroupProject,
  restoreProjectGroup,
  type SortKeyChange,
  updateProjectGroup,
} from '@dawwen/core';
import {
  Button,
  Dialog,
  EmptyState,
  ListItem,
  Menu,
  type MenuItem,
  Sheet,
  Skeleton,
  SPACING,
  Text,
  TextField,
} from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationScreen } from '../shell/screen';
import { type Client, recordedChanges, useUndoable } from '../shell/undoable';
import { WORKSPACES_QUERY, type WorkspaceRow } from '../workspaces/workspace-form';
import {
  groupableProjectsOf,
  groupsOf,
  moveGroupKeys,
  newGroupKey,
  projectsInGroup,
} from './groups';
import {
  type GroupRow,
  isLiveWorkspace,
  PROJECT_GROUPS_QUERY,
  type ProjectRow,
  PROJECTS_QUERY,
} from './model';

const WORDS = {
  failed: 'projects.failed',
  undo: 'projects.undo',
  undone: 'projects.undone',
  undoFailed: 'projects.undo_failed',
} as const;

/** Each key its own `project_group.update`, so another device's rename survives (§3.4 rule 2). */
async function writeGroupKeys(client: Client, changes: readonly SortKeyChange[]): Promise<void> {
  for (const { id, sort_key } of changes) {
    await client.write(updateProjectGroup, { id, patch: { sort_key } });
  }
}

export function GroupManager({ workspaceId }: { workspaceId: string }) {
  const onBack = () => {
    // Back to the workspace's projects, also when the page was opened from a link.
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/w/[workspaceId]', params: { workspaceId } });
  };
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  if (!client) {
    return (
      <DestinationScreen id="project-groups" isBelowTab onBack={onBack}>
        <Loading />
      </DestinationScreen>
    );
  }
  return <Manager workspaceId={workspaceId} onBack={onBack} />;
}

type Prompt =
  | { kind: 'name'; group: GroupRow | undefined }
  | { kind: 'delete'; group: GroupRow; projects: string[] };

function Manager({ workspaceId, onBack }: { workspaceId: string; onBack: () => void }) {
  const { t } = useI18n();
  const workspaces = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const groups = useQuery<GroupRow>(PROJECT_GROUPS_QUERY);
  const projects = useQuery<ProjectRow>(PROJECTS_QUERY);
  const { hasSynced } = useSyncStatus();
  const { run, isBusy } = useUndoable(WORDS);
  const [prompt, setPrompt] = useState<Prompt>();
  const close = () => {
    setPrompt(undefined);
  };

  const workspace = workspaces.data.find((row) => row.id === workspaceId && isLiveWorkspace(row));
  const entries = useMemo(
    () => groupsOf(groups.data, projects.data, workspaceId),
    [groups.data, projects.data, workspaceId],
  );
  const ordered = entries.map((entry) => entry.group);
  const groupable = useMemo(
    () => groupableProjectsOf(projects.data, workspaceId),
    [projects.data, workspaceId],
  );

  // What the device has shows at once, also offline. Nothing before the first complete sync is not a missing one yet.
  if (workspaces.isLoading || groups.isLoading || (!workspace && !hasSynced)) {
    return (
      <DestinationScreen id="project-groups" isBelowTab onBack={onBack}>
        <Loading />
      </DestinationScreen>
    );
  }
  // A workspace that is archived, deleted or not on this device: the registered "not here" state.
  if (!workspace) return <DestinationScreen id="project-groups" isBelowTab onBack={onBack} />;

  const create = (name: string) =>
    run(async (client) => {
      const { sort_key, changes } = newGroupKey(ordered);
      await writeGroupKeys(client, changes);
      const id = client.newId();
      await client.write(createProjectGroup, { id, workspace_id: workspaceId, name, sort_key });
      return { message: t('projects.group_created_toast', { name }) };
    });

  const rename = (group: GroupRow, name: string) =>
    run(async (client) => {
      const before = group.name;
      await client.write(updateProjectGroup, { id: group.id, patch: { name } });
      return {
        message: t('projects.group_renamed_toast', { name }),
        undo: async (again) => {
          await again.write(updateProjectGroup, { id: group.id, patch: { name: before } });
        },
      };
    });

  const move = (index: number, by: -1 | 1) =>
    void run(async (client) => {
      const group = ordered[index];
      const changes = moveGroupKeys(ordered, index, by);
      const before = ordered.filter((row) => changes.some((change) => change.id === row.id));
      await writeGroupKeys(client, changes);
      return {
        message: t('projects.group_moved_toast', { name: group?.name ?? '' }),
        undo: (again) => writeGroupKeys(again, before),
      };
    });

  const remove = (group: GroupRow, inGroup: readonly string[]) =>
    void run(async (client) => {
      const command = await client.write(deleteProjectGroup, { id: group.id });
      // The projects the delete took out of the group on this device, as it recorded them; the list it showed if the
      // record cannot be read.
      const ungrouped = await recordedChanges(client, command).then(
        (changes) =>
          changes
            .filter((change) => change.entity_type === 'projects')
            .map((change) => change.entity_id),
        () => inGroup,
      );
      return {
        message: t('projects.group_deleted_toast', { name: group.name }),
        // The group first, then its projects into it again (02 §5.4: the inverses, last first). A project deleted or
        // moved to another workspace since is refused on its own, and the others still go back.
        undo: async (again) => {
          await again.write(restoreProjectGroup, { id: group.id });
          let missed = 0;
          for (const id of ungrouped) {
            try {
              await again.write(regroupProject, { id, group_id: group.id });
            } catch {
              missed += 1;
            }
          }
          return missed > 0 ? t('projects.group_undo_partial', { count: missed }) : undefined;
        },
      };
    });

  const regroup = (project: ProjectRow, group: GroupRow | null) =>
    void run(async (client) => {
      const before = project.group_id;
      await client.write(regroupProject, { id: project.id, group_id: group?.id ?? null });
      return {
        message: t('projects.regrouped_toast', {
          project: project.name,
          group: group?.name ?? t('projects.no_group'),
        }),
        undo: async (again) => {
          await again.write(regroupProject, { id: project.id, group_id: before });
        },
      };
    });

  const menuOf = (group: GroupRow, index: number): [MenuItem, ...MenuItem[]] => [
    {
      label: t('projects.group_rename'),
      icon: 'pencil',
      isDisabled: isBusy,
      onPress: () => {
        setPrompt({ kind: 'name', group });
      },
    },
    {
      label: t('projects.group_move_up'),
      icon: 'chevron-up',
      isDisabled: isBusy || index === 0,
      onPress: () => {
        move(index, -1);
      },
    },
    {
      label: t('projects.group_move_down'),
      icon: 'chevron-down',
      isDisabled: isBusy || index === ordered.length - 1,
      onPress: () => {
        move(index, 1);
      },
    },
    {
      label: t('projects.group_delete'),
      icon: 'trash-2',
      isDanger: true,
      isDisabled: isBusy,
      onPress: () => {
        setPrompt({ kind: 'delete', group, projects: projectsInGroup(projects.data, group.id) });
      },
    },
  ];

  const groupName = (project: ProjectRow) =>
    ordered.find((group) => group.id === project.group_id)?.name ?? t('projects.no_group');

  return (
    <DestinationScreen id="project-groups" isBelowTab title={workspace.name} onBack={onBack}>
      <View style={styles.page} testID="group-manager">
        <Text variant="heading" isHeading>
          {t('shell.project_groups')}
        </Text>
        <Text color="muted">{t('projects.groups_intro')}</Text>
        <Button
          label={t('projects.group_new')}
          icon="plus"
          kind="secondary"
          onPress={() => {
            setPrompt({ kind: 'name', group: undefined });
          }}
          testID="group-new"
        />
        {entries.length === 0 ? (
          <EmptyState icon="layout-grid" title={t('projects.groups_empty')} />
        ) : (
          <View role="list" testID="groups">
            {entries.map(({ group, projects: count }, index) => (
              <View key={group.id} role="listitem" testID={`group-row-${group.id}`}>
                <ListItem
                  title={group.name}
                  subtitle={t('projects.count', { count })}
                  trailing={
                    <Menu
                      label={t('projects.group_more', { name: group.name })}
                      items={menuOf(group, index)}
                      testID={`group-menu-${group.id}`}
                    />
                  }
                />
              </View>
            ))}
          </View>
        )}

        <Text variant="heading" isHeading>
          {t('projects.groups_projects')}
        </Text>
        {groupable.length === 0 ? (
          <Text color="muted">{t('projects.groups_no_projects')}</Text>
        ) : (
          <View role="list" testID="group-projects">
            {groupable.map((project) => (
              <View key={project.id} role="listitem" testID={`group-project-${project.id}`}>
                <ListItem
                  title={project.name}
                  subtitle={groupName(project)}
                  trailing={
                    <Menu
                      label={t('projects.group_of', { project: project.name })}
                      icon="layout-grid"
                      items={[
                        {
                          label: t('projects.no_group'),
                          isDisabled: isBusy || project.group_id === null,
                          onPress: () => {
                            regroup(project, null);
                          },
                        },
                        ...ordered.map((group): MenuItem => ({
                          label: group.name,
                          isContent: true,
                          isDisabled: isBusy || group.id === project.group_id,
                          onPress: () => {
                            regroup(project, group);
                          },
                        })),
                      ]}
                      testID={`group-of-${project.id}`}
                    />
                  }
                />
              </View>
            ))}
          </View>
        )}
      </View>

      <NameSheet
        isOpen={prompt?.kind === 'name'}
        group={prompt?.kind === 'name' ? prompt.group : undefined}
        isBusy={isBusy}
        onClose={close}
        onSave={async (group, name) => {
          if (await (group ? rename(group, name) : create(name))) close();
        }}
      />

      {prompt?.kind === 'delete' && (
        <Dialog
          isOpen
          onClose={close}
          title={t('projects.group_delete_title', { name: prompt.group.name })}
          message={t('projects.group_delete_message', { count: prompt.projects.length })}
          actions={[
            {
              label: t('projects.group_delete_ok'),
              kind: 'danger',
              onPress: () => {
                const { group, projects: inGroup } = prompt;
                close();
                remove(group, inGroup);
              },
              testID: 'group-delete-ok',
            },
            { label: t('projects.cancel'), kind: 'quiet', onPress: close },
          ]}
        />
      )}
    </DestinationScreen>
  );
}

interface NameSheetProps {
  isOpen: boolean;
  /** The group to rename; none for a new one. */
  group: GroupRow | undefined;
  isBusy: boolean;
  onClose: () => void;
  onSave: (group: GroupRow | undefined, name: string) => Promise<void>;
}

function NameSheet(props: NameSheetProps) {
  // A new form for each opening: nothing typed before stays in it.
  return <NameForm key={`${props.group?.id ?? 'new'}-${String(props.isOpen)}`} {...props} />;
}

function NameForm({ isOpen, group, isBusy, onClose, onSave }: NameSheetProps) {
  const { t } = useI18n();
  const [name, setName] = useState(group?.name ?? '');
  const [isMissing, setMissing] = useState(false);

  const save = async () => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setMissing(true);
      return;
    }
    if (trimmed === group?.name) {
      onClose();
      return;
    }
    await onSave(group, trimmed);
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        group ? t('projects.group_rename_title', { name: group.name }) : t('projects.group_new')
      }
      closeLabel={t('app.close')}
      footer={
        <Button
          label={t(group ? 'projects.group_save' : 'projects.group_create')}
          onPress={() => void save()}
          isBusy={isBusy}
          testID="group-save"
        />
      }
    >
      <TextField
        label={t('projects.group_name')}
        value={name}
        onChangeText={(text) => {
          setName(text);
          setMissing(false);
        }}
        maxLength={PLACE_NAME_MAX}
        error={isMissing ? t('projects.group_name_required') : undefined}
        autoFocus
        testID="group-name"
      />
    </Sheet>
  );
}

const SKELETON_ROWS = 3;

function Loading() {
  const { t } = useI18n();
  return (
    <View
      aria-busy
      aria-label={t('projects.groups_loading')}
      role="progressbar"
      testID="groups-loading"
    >
      {Array.from({ length: SKELETON_ROWS }, (_, n) => (
        <View key={n} style={styles.skeletonRow}>
          <Skeleton width="60%" />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: 'stretch', gap: SPACING.md },
  skeletonRow: { minHeight: 56, justifyContent: 'center', paddingHorizontal: SPACING.lg },
});
