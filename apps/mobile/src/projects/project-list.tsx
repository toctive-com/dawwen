// SPDX-License-Identifier: AGPL-3.0-only
// The projects of one workspace in their groups (E4 F4.2 Behaviors 1–2, T4.2-07): each group folds away, projects of
// no group come last, and archived ones show on request. Every row has its status and progress. Everything is read on
// the device, so the list works offline.
import type { MessageKey } from '@dawwen/i18n';
import { Button, EmptyState, ListItem, ProgressRing, Skeleton, SPACING, Text } from '@dawwen/ui';
import { useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import type { Progress, ProjectStatus } from '@dawwen/core';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationScreen } from '../shell/screen';
import { WORKSPACES_QUERY, type WorkspaceRow } from '../workspaces/workspace-list';
import { CollapsibleHeading } from './collapsible';
import {
  buildProjectList,
  isLiveWorkspace,
  type GroupRow,
  PROJECT_GROUPS_QUERY,
  PROJECT_ITEMS_QUERY,
  type ProjectEntry,
  type ProjectItemRow,
  type ProjectRow,
  PROJECTS_QUERY,
} from './model';

export const PROJECT_STATUS_LABELS: Readonly<Record<ProjectStatus, MessageKey>> = {
  active: 'projects.status_active',
  paused: 'projects.status_paused',
  done: 'projects.status_done',
  archived: 'projects.status_archived',
};

/** "3 من 5", or that nothing counts yet. */
export function useProgressText(): (progress: Progress) => string {
  const { t } = useI18n();
  return (progress) =>
    progress.total === 0
      ? t('projects.no_progress')
      : t('projects.progress', { done: progress.done, total: progress.total });
}

const goToWorkspaces = () => {
  router.dismissTo('/w');
};

export function ProjectList({
  workspaceId,
  chosenProjectId,
}: {
  /** The workspace of the page; or none on a project's page, which shows the list of its own. */
  workspaceId: string | undefined;
  chosenProjectId: string | undefined;
}) {
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  if (!client) {
    return (
      <DestinationScreen id="workspace" isBelowTab onBack={goToWorkspaces}>
        <Loading />
      </DestinationScreen>
    );
  }
  return <List workspaceId={workspaceId} chosenProjectId={chosenProjectId} />;
}

function List({
  workspaceId,
  chosenProjectId,
}: {
  workspaceId: string | undefined;
  chosenProjectId: string | undefined;
}) {
  const { t } = useI18n();
  const workspaces = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const projects = useQuery<ProjectRow>(PROJECTS_QUERY);
  const groups = useQuery<GroupRow>(PROJECT_GROUPS_QUERY);
  const items = useQuery<ProjectItemRow>(PROJECT_ITEMS_QUERY);
  const { hasSynced } = useSyncStatus();
  const [showArchived, setShowArchived] = useState(false);
  // Folded groups stay folded while the list is shown, also when another project is chosen beside it.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());

  const shownWorkspaceId =
    workspaceId ?? projects.data.find((project) => project.id === chosenProjectId)?.workspace_id;
  // An archived workspace has no page: its link shows the registered "not here" state.
  const workspace = workspaces.data.find(
    (row) => row.id === shownWorkspaceId && isLiveWorkspace(row),
  );
  const list = useMemo(
    () =>
      shownWorkspaceId === undefined
        ? undefined
        : buildProjectList({
            workspaceId: shownWorkspaceId,
            projects: projects.data,
            groups: groups.data,
            items: items.data,
            showArchived,
          }),
    [shownWorkspaceId, projects.data, groups.data, items.data, showArchived],
  );

  // What the device has shows at once, also offline. Nothing before the first complete sync is not a missing one yet.
  if (workspaces.isLoading || projects.isLoading || (!workspace && !hasSynced)) {
    return (
      <DestinationScreen id="workspace" isBelowTab onBack={goToWorkspaces}>
        <Loading />
      </DestinationScreen>
    );
  }
  // A link to a workspace that is archived, deleted or not on this device: the registered "not here" state.
  if (!workspace || !list) {
    return <DestinationScreen id="workspace" isBelowTab onBack={goToWorkspaces} />;
  }

  const toggle = (key: string) => {
    setFolded((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  return (
    <DestinationScreen
      id="workspace"
      isBelowTab
      title={workspace.name}
      onBack={goToWorkspaces}
      actions={
        workspaceId !== undefined && (
          <Button
            kind="quiet"
            icon="calendar"
            label={t('calendar.open')}
            onPress={() => {
              // A new entry of the history: Back in a browser comes back to the projects.
              router.push({
                pathname: '/w/[workspaceId]',
                params: { workspaceId, view: 'calendar' },
              });
            }}
            testID="open-calendar"
          />
        )
      }
    >
      <View style={styles.page} testID="project-list">
        <View style={styles.heading}>
          <Text variant="heading" isHeading>
            {t('projects.title')}
          </Text>
          <Text variant="label" color="muted" testID="project-count">
            {t('projects.count', { count: list.total - (showArchived ? 0 : list.archived) })}
          </Text>
        </View>
        {list.total === 0 ? (
          <EmptyState icon="layout-grid" title={t('projects.empty')} />
        ) : (
          list.sections.map(({ group, projects: entries }) => {
            const key = group?.id ?? 'none';
            const isOpen = !folded.has(key);
            return (
              <View key={key} testID={`group-${key}`}>
                <CollapsibleHeading
                  title={group?.name ?? t('projects.no_group')}
                  count={t('projects.group_count', { count: entries.length })}
                  isOpen={isOpen}
                  onToggle={() => {
                    toggle(key);
                  }}
                  testID={`group-${key}-toggle`}
                />
                {isOpen && entries.length > 0 && (
                  <View role="list">
                    {entries.map((entry) => (
                      <ProjectRowView
                        key={entry.project.id}
                        entry={entry}
                        isChosen={entry.project.id === chosenProjectId}
                        isAnyChosen={chosenProjectId !== undefined}
                      />
                    ))}
                  </View>
                )}
              </View>
            );
          })
        )}
        {/* The groups of the workspace are managed on their own page (T4.2-09). */}
        <Button
          kind="quiet"
          icon="layout-grid"
          label={t('projects.groups_manage')}
          onPress={() => {
            router.push({
              pathname: '/w/[workspaceId]/groups',
              params: { workspaceId: workspace.id },
            });
          }}
          testID="manage-groups"
        />
        {list.archived > 0 && (
          <Button
            kind="quiet"
            label={
              showArchived
                ? t('projects.hide_archived')
                : t('projects.show_archived', { count: list.archived })
            }
            onPress={() => {
              setShowArchived(!showArchived);
            }}
            testID="toggle-archived"
          />
        )}
      </View>
    </DestinationScreen>
  );
}

function ProjectRowView({
  entry: { project, status, progress },
  isChosen,
  isAnyChosen,
}: {
  entry: ProjectEntry;
  isChosen: boolean;
  isAnyChosen: boolean;
}) {
  const { t } = useI18n();
  const progressText = useProgressText();
  return (
    <View role="listitem">
      <ListItem
        title={project.name}
        // Marked while it is open beside the list.
        isSelected={isChosen}
        subtitle={`${t(PROJECT_STATUS_LABELS[status])} · ${progressText(progress)}`}
        leading={
          <ProgressRing
            value={progress.ratio ?? 0}
            label={t('projects.progress_label')}
            size={32}
          />
        }
        onPress={() => {
          // One step back leads to the list, also after looking at many projects.
          const route = { pathname: '/p/[projectId]', params: { projectId: project.id } } as const;
          if (isAnyChosen) router.replace(route);
          else router.push(route);
        }}
        testID={`project-${project.id}`}
      />
    </View>
  );
}

const SKELETON_ROWS = 3;

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('projects.loading')} role="progressbar" testID="projects-loading">
      {Array.from({ length: SKELETON_ROWS }, (_, n) => (
        <View key={n} style={styles.skeletonRow}>
          <Skeleton width={32} height={32} radius="full" />
          <Skeleton width="60%" />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: 'stretch', gap: SPACING.md },
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
  },
});
