// SPDX-License-Identifier: AGPL-3.0-only
// A project's page (E4 F4.2 Behaviors 1 and 6, T4.2-07): its status, its progress, the "ليه؟" line of its goal (F7.1),
// and its items with their subtasks. The status changes are the commands of T4.2-03; a project that is done with open
// items asks first whether to close them or take them out of it, and a move to another workspace shows how many items go
// with it (F4.2-AC3). Everything is read and changed on the device, so the page works offline.
import {
  completeTask,
  moveProject,
  projectProgress,
  type ProjectStatus,
  removeProjectItems,
  setProjectStatus,
} from '@dawwen/core';
import type { MessageKey } from '@dawwen/i18n';
import {
  Badge,
  Dialog,
  ListItem,
  Menu,
  type MenuItem,
  ProgressRing,
  Skeleton,
  SPACING,
  StatusIcon,
  Text,
  useToast,
  useWindowClass,
  WorkspacePill,
} from '@dawwen/ui';
import { type SyncClient, useQuery, useSyncClient, useSyncStatus } from '@dawwen/sync/client';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n';
import { DestinationScreen } from '../shell/screen';
import { lookOf, WORKSPACES_QUERY, type WorkspaceRow } from '../workspaces/workspace-list';
import { CollapsibleHeading } from './collapsible';
import {
  actionsOf,
  buildProjectItems,
  isLiveWorkspace,
  type ItemNode,
  movingItemsOf,
  openItemsOf,
  type ProjectAction,
  type ProjectItemRow,
  type ProjectRow,
  PROJECT_ITEMS_QUERY,
  PROJECTS_QUERY,
  projectStatusOf,
  treeItemsOf,
  statusOfAction,
} from './model';
import { PROJECT_STATUS_LABELS, useProgressText } from './project-list';

/** As many items as `project.removeItems` takes in one command. */
const REMOVE_ITEMS_MAX = 1000;

const ACTION_LABELS: Readonly<Record<ProjectAction, MessageKey>> = {
  pause: 'projects.action_pause',
  resume: 'projects.action_resume',
  done: 'projects.action_done',
  archive: 'projects.action_archive',
  reopen: 'projects.action_reopen',
};

const ITEM_STATUS_LABELS = {
  inbox: 'items.status_inbox',
  todo: 'items.status_todo',
  in_progress: 'items.status_in_progress',
  waiting: 'items.status_waiting',
  done: 'items.status_done',
  cancelled: 'items.status_cancelled',
  someday: 'items.status_someday',
} as const satisfies Record<string, MessageKey>;

export function ProjectPage({ projectId }: { projectId: string }) {
  // While the database of the user opens, nothing can be read yet.
  const client = useSyncClient();
  const isCompact = useWindowClass() === 'compact';
  if (!client) {
    return (
      <DestinationScreen id="project" isBelowTab={isCompact}>
        <Loading />
      </DestinationScreen>
    );
  }
  return <Page projectId={projectId} client={client} />;
}

function Page({ projectId, client }: { projectId: string; client: SyncClient }) {
  const projects = useQuery<ProjectRow>(PROJECTS_QUERY);
  const items = useQuery<ProjectItemRow>(PROJECT_ITEMS_QUERY);
  const workspaces = useQuery<WorkspaceRow>(WORKSPACES_QUERY);
  const { hasSynced } = useSyncStatus();
  // Beside the list there is nothing to go back to: the list is there.
  const isCompact = useWindowClass() === 'compact';

  const project = projects.data.find((row) => row.id === projectId);
  const workspace = project && workspaces.data.find((row) => row.id === project.workspace_id);
  if (projects.isLoading || workspaces.isLoading || (!workspace && !hasSynced)) {
    return (
      <DestinationScreen id="project" isBelowTab={isCompact}>
        <Loading />
      </DestinationScreen>
    );
  }
  // A link to a project that is deleted or not on this device, or whose workspace is archived (it has no page either):
  // the registered "not here" state.
  if (!project || !workspace || !isLiveWorkspace(workspace)) {
    return <DestinationScreen id="project" isBelowTab={isCompact} />;
  }

  return (
    <DestinationScreen
      id="project"
      isBelowTab={isCompact}
      title={project.name}
      onBack={() => {
        router.dismissTo({
          pathname: '/w/[workspaceId]',
          params: { workspaceId: project.workspace_id },
        });
      }}
    >
      <Content project={project} items={items.data} workspaces={workspaces.data} client={client} />
    </DestinationScreen>
  );
}

type Prompt =
  | { kind: 'done'; open: ProjectItemRow[] }
  | { kind: 'choose-workspace' }
  | { kind: 'move'; target: WorkspaceRow };

function Content({
  project,
  items,
  workspaces,
  client,
}: {
  project: ProjectRow;
  items: readonly ProjectItemRow[];
  workspaces: readonly WorkspaceRow[];
  client: SyncClient;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const progressText = useProgressText();
  const [prompt, setPrompt] = useState<Prompt>();
  const [isBusy, setBusy] = useState(false);
  const [isClosedOpen, setClosedOpen] = useState(false);

  const status = projectStatusOf(project);
  const progress = projectProgress(treeItemsOf(items), project.id);
  const tree = useMemo(() => buildProjectItems(items, project.id), [items, project.id]);
  const workspace = workspaces.find((row) => row.id === project.workspace_id);
  // An archived workspace takes no projects.
  const otherWorkspaces = workspaces.filter(
    (row) => row.id !== project.workspace_id && isLiveWorkspace(row),
  );

  /** Runs the commands one after the other; a refusal stops the rest and says so. Each is undoable on its own. */
  const run = async (writes: (() => Promise<unknown>)[]) => {
    setPrompt(undefined);
    setBusy(true);
    try {
      for (const write of writes) await write();
    } catch {
      toast.show({ message: t('projects.failed'), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  const setStatus = (to: ProjectStatus) => () =>
    client.write(setProjectStatus, { id: project.id, status: to });

  const choose = (action: ProjectAction) => {
    const open = openItemsOf(items, project.id);
    // F4.2 Behavior 1: "فيه 3 حاجات لسه مفتوحة — أقفلهم ولا أنقلهم؟" before the project is done.
    if (action === 'done' && open.length > 0) setPrompt({ kind: 'done', open });
    else void run([setStatus(statusOfAction(action))]);
  };

  const menuItems: MenuItem[] = actionsOf(status).map((action) => ({
    label: t(ACTION_LABELS[action]),
    isDisabled: isBusy,
    onPress: () => {
      choose(action);
    },
  }));
  if (otherWorkspaces.length > 0) {
    menuItems.push({
      label: t('projects.action_move'),
      isDisabled: isBusy,
      onPress: () => {
        setPrompt({ kind: 'choose-workspace' });
      },
    });
  }
  const [firstItem, ...moreItems] = menuItems;

  return (
    <View style={styles.page} testID="project-page">
      <View style={styles.header} testID="project-header">
        <View style={styles.summary}>
          <ProgressRing
            value={progress.ratio ?? 0}
            label={t('projects.progress_label')}
            size={48}
          />
          <View style={styles.summaryTexts}>
            <View style={styles.badges}>
              <Badge
                label={t(PROJECT_STATUS_LABELS[status])}
                tone={status === 'done' ? 'success' : status === 'active' ? 'accent' : 'neutral'}
              />
              {workspace && (
                <WorkspacePill workspace={{ name: workspace.name, ...lookOf(workspace) }} />
              )}
            </View>
            <Text color="muted" testID="project-progress">
              {progressText(progress)}
            </Text>
          </View>
        </View>
        {firstItem && (
          <Menu
            label={t('projects.actions')}
            items={[firstItem, ...moreItems]}
            testID="project-actions"
          />
        )}
      </View>

      {/* The goal comes with F7.1: until its table syncs, the line says whether a goal is linked. */}
      <View style={styles.why} testID="project-why">
        <Text variant="label">{t('projects.why')}</Text>
        <Text color="muted">
          {project.goal_id ? t('projects.goal_linked') : t('projects.no_goal')}
        </Text>
      </View>

      <View style={styles.items}>
        <Text variant="heading" isHeading>
          {t('projects.items_open')}
        </Text>
        {tree.open.length === 0 && tree.closed.length === 0 ? (
          <Text color="muted" testID="project-items-empty">
            {t('projects.items_empty')}
          </Text>
        ) : (
          <ItemTree nodes={tree.open} testID="project-items-open" />
        )}
        {tree.closed.length > 0 && (
          <>
            <CollapsibleHeading
              title={t('projects.items_closed')}
              count={t('projects.group_count', { count: tree.closed.length })}
              isOpen={isClosedOpen}
              onToggle={() => {
                setClosedOpen(!isClosedOpen);
              }}
              testID="project-items-closed-toggle"
            />
            {isClosedOpen && <ItemTree nodes={tree.closed} testID="project-items-closed" />}
          </>
        )}
      </View>

      {prompt?.kind === 'done' && (
        <Dialog
          isOpen
          onClose={() => {
            setPrompt(undefined);
          }}
          title={t('projects.done_prompt', { count: prompt.open.length })}
          message={t('projects.done_prompt_message')}
          actions={[
            {
              label: t('projects.done_close'),
              onPress: () => {
                // The deepest first: a parent is closed after its subtasks.
                const ordered = deepestFirst(prompt.open);
                void run([
                  ...ordered.map((item) => () => client.write(completeTask, { id: item.id })),
                  setStatus('done'),
                ]);
              },
              testID: 'done-close',
            },
            {
              label: t('projects.done_move'),
              kind: 'secondary',
              onPress: () => {
                const ids = prompt.open.map((item) => item.id);
                // The command takes a bounded number of items at a time.
                const chunks = Array.from(
                  { length: Math.ceil(ids.length / REMOVE_ITEMS_MAX) },
                  (_, n) => ids.slice(n * REMOVE_ITEMS_MAX, (n + 1) * REMOVE_ITEMS_MAX),
                );
                void run([
                  ...chunks.map(
                    (item_ids) => () =>
                      client.write(removeProjectItems, { id: project.id, item_ids }),
                  ),
                  setStatus('done'),
                ]);
              },
              testID: 'done-move',
            },
            {
              label: t('projects.cancel'),
              kind: 'quiet',
              onPress: () => {
                setPrompt(undefined);
              },
            },
          ]}
        />
      )}

      {prompt?.kind === 'choose-workspace' && (
        <Dialog
          isOpen
          onClose={() => {
            setPrompt(undefined);
          }}
          title={t('projects.action_move')}
          actions={[
            {
              label: t('projects.cancel'),
              kind: 'quiet',
              onPress: () => {
                setPrompt(undefined);
              },
            },
          ]}
        >
          <View role="list" testID="move-targets">
            {otherWorkspaces.map((target) => (
              <View key={target.id} role="listitem">
                <ListItem
                  title={target.name}
                  leading={<WorkspacePill workspace={{ name: '', ...lookOf(target) }} />}
                  onPress={() => {
                    setPrompt({ kind: 'move', target });
                  }}
                  testID={`move-to-${target.id}`}
                />
              </View>
            ))}
          </View>
        </Dialog>
      )}

      {prompt?.kind === 'move' && (
        <Dialog
          isOpen
          onClose={() => {
            setPrompt(undefined);
          }}
          title={t('projects.move_title', { project: project.name, workspace: prompt.target.name })}
          // F4.2-AC3: the count first, "12 حاجة هتتنقل"; then one command moves the project and all of them.
          message={t('projects.move_count', { count: movingItemsOf(items, project.id) })}
          actions={[
            {
              label: t('projects.move_ok'),
              onPress: () => {
                const workspaceId = prompt.target.id;
                void run([
                  () => client.write(moveProject, { id: project.id, workspace_id: workspaceId }),
                ]);
              },
              testID: 'move-ok',
            },
            {
              label: t('projects.cancel'),
              kind: 'quiet',
              onPress: () => {
                setPrompt(undefined);
              },
            },
          ]}
        />
      )}
    </View>
  );
}

/** Subtasks before their parents, so that none is closed while one of its own is still open. */
function deepestFirst(items: readonly ProjectItemRow[]): ProjectItemRow[] {
  const parents = new Map(items.map((item) => [item.id, item.parent_item_id]));
  const depthOf = (item: ProjectItemRow): number => {
    let depth = 0;
    for (let parent = item.parent_item_id; parent !== null && depth < 4; depth++) {
      parent = parents.get(parent) ?? null;
    }
    return depth;
  };
  return [...items].sort((a, b) => depthOf(b) - depthOf(a));
}

function ItemTree({ nodes, testID }: { nodes: readonly ItemNode[]; testID: string }) {
  return (
    <View role="list" testID={testID}>
      {nodes.map((node) => (
        <ItemRowView key={node.item.id} node={node} depth={0} />
      ))}
    </View>
  );
}

function ItemRowView({ node, depth }: { node: ItemNode; depth: number }) {
  const { t } = useI18n();
  const { item, status, children, progress } = node;
  const parts = [
    status && t(ITEM_STATUS_LABELS[status]),
    progress &&
      progress.total > 0 &&
      t('projects.subtasks', { done: progress.done, total: progress.total }),
  ].filter((part): part is string => !!part);
  return (
    <View role="listitem" style={{ paddingStart: depth * SPACING.xl }}>
      <ListItem
        title={item.title}
        {...(parts.length > 0 && { subtitle: parts.join(' · ') })}
        {...(status && { leading: <StatusIcon status={status} label={null} /> })}
        testID={`item-${item.id}`}
      />
      {children.length > 0 && (
        <View role="list">
          {children.map((child) => (
            <ItemRowView key={child.item.id} node={child} depth={depth + 1} />
          ))}
        </View>
      )}
    </View>
  );
}

function Loading() {
  const { t } = useI18n();
  return (
    <View aria-busy aria-label={t('projects.loading')} role="progressbar" testID="project-loading">
      <View style={styles.summary}>
        <Skeleton width={48} height={48} radius="full" />
        <Skeleton width="50%" />
      </View>
      <Skeleton width="80%" />
      <Skeleton width="70%" />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignSelf: 'stretch', gap: SPACING.xl },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  summary: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, flex: 1 },
  summaryTexts: { gap: SPACING.xs, flexShrink: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, alignItems: 'center' },
  why: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, alignItems: 'baseline' },
  items: { gap: SPACING.sm },
});
