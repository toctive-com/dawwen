// SPDX-License-Identifier: AGPL-3.0-only
// What the project screens show (E4 F4.2 Behaviors 1, 2 and 6, T4.2-07), as pure functions of the rows the device has
// synced: the projects of a workspace in their groups, a project's items with their subtasks, and the progress of both.
// The screens read the rows with `useQuery`; these functions decide, so they are tested without a screen.
import {
  canChangeProjectStatus,
  comparePriority,
  type ItemPriority,
  type ItemStatus,
  isClosedStatus,
  itemStatusSchema,
  itemTypeSchema,
  type Progress,
  type ProjectStatus,
  projectProgress,
  projectStatusSchema,
  subtaskProgress,
  type TreeItem,
} from '@dawwen/core';

export interface ProjectRow {
  id: string;
  workspace_id: string;
  group_id: string | null;
  /** The goal that answers "ليه؟" (F7.1). */
  goal_id: string | null;
  name: string;
  status: string;
  sort_key: string;
}

export interface GroupRow {
  id: string;
  workspace_id: string;
  name: string;
  sort_key: string;
}

export interface ProjectItemRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  parent_item_id: string | null;
  type: string;
  title: string;
  status: string | null;
  priority: number | null;
  sort_key: string;
}

/** Live projects of every workspace; a screen keeps those of its own. A deleted one is in Recently deleted (F0.5). */
export const PROJECTS_QUERY =
  'SELECT id, workspace_id, group_id, goal_id, name, status, sort_key FROM projects ' +
  'WHERE deleted_at IS NULL ORDER BY sort_key, id';

export const PROJECT_GROUPS_QUERY =
  'SELECT id, workspace_id, name, sort_key FROM project_groups ' +
  'WHERE deleted_at IS NULL ORDER BY sort_key, id';

/**
 * Live items in a project, and the subtasks of those, wherever their own project is: a subtask counts through its parent
 * (F4.2 "Edge cases"). Subtasks are at most three deep (Behavior 6).
 */
export const PROJECT_ITEMS_QUERY =
  'SELECT id, workspace_id, project_id, parent_item_id, type, title, status, priority, sort_key FROM items ' +
  'WHERE deleted_at IS NULL AND (project_id IS NOT NULL OR parent_item_id IS NOT NULL) ORDER BY sort_key, id';

/** A workspace that is not archived: one projects are shown in and moved to (F4.1 Behavior 1). */
export const isLiveWorkspace = (workspace: { archived_at: string | null }): boolean =>
  workspace.archived_at === null;

/** A status the database does not know reads as `active`, so the project still shows. */
export const projectStatusOf = (project: Pick<ProjectRow, 'status'>): ProjectStatus =>
  projectStatusSchema.safeParse(project.status).data ?? 'active';

const itemStatusOf = (item: Pick<ProjectItemRow, 'status'>): ItemStatus | null =>
  itemStatusSchema.safeParse(item.status).data ?? null;

/**
 * The rows as the subtask functions of core read them (T4.2-05): a type or a status this build does not know counts as
 * none, so such an item is in no progress. A subtask whose parent is not among the rows (deleted, which does not take its
 * subtasks with it, or not synced) is top-level, as the list shows it: it counts in its project's progress, like the
 * done prompt counts it.
 */
export function treeItemsOf(items: readonly ProjectItemRow[]): TreeItem[] {
  const ids = new Set(items.map((item) => item.id));
  return items.map((item) => ({
    id: item.id,
    parent_item_id:
      item.parent_item_id !== null && ids.has(item.parent_item_id) ? item.parent_item_id : null,
    project_id: item.project_id,
    type: itemTypeSchema.safeParse(item.type).data ?? 'note',
    status: itemStatusOf(item),
  }));
}

export interface ProjectEntry {
  project: ProjectRow;
  status: ProjectStatus;
  progress: Progress;
}

export interface ProjectSection {
  /** NULL: the projects of no group, after the groups. */
  group: GroupRow | null;
  projects: ProjectEntry[];
}

export interface ProjectList {
  sections: ProjectSection[];
  /** Shown and hidden projects together. */
  total: number;
  /** Archived projects of the workspace, shown only on request. */
  archived: number;
}

const bySortKey = <Row extends { sort_key: string; id: string }>(a: Row, b: Row) =>
  a.sort_key === b.sort_key ? (a.id < b.id ? -1 : 1) : a.sort_key < b.sort_key ? -1 : 1;

/**
 * The projects of one workspace in their groups, each group in its `sort_key` order and the projects in theirs (F4.2
 * Behavior 2). Projects of no group, or of a group that is gone, come last. A group without a shown project is still
 * listed, so the owner sees it. Archived projects are hidden unless `showArchived`.
 */
export function buildProjectList({
  workspaceId,
  projects,
  groups,
  items,
  showArchived,
}: {
  workspaceId: string;
  projects: readonly ProjectRow[];
  groups: readonly GroupRow[];
  items: readonly ProjectItemRow[];
  showArchived: boolean;
}): ProjectList {
  const own = projects.filter((project) => project.workspace_id === workspaceId).sort(bySortKey);
  const ownGroups = groups.filter((group) => group.workspace_id === workspaceId).sort(bySortKey);
  const groupIds = new Set(ownGroups.map((group) => group.id));
  // Done / (total − cancelled) of the items that are not subtasks (F4.2 Behavior 6).
  const tree = treeItemsOf(items);
  const entries = own.map((project): ProjectEntry => ({
    project,
    status: projectStatusOf(project),
    progress: projectProgress(tree, project.id),
  }));
  const shown = entries.filter((entry) => showArchived || entry.status !== 'archived');
  const inGroup = (id: string | null) =>
    shown.filter((entry) =>
      id === null
        ? entry.project.group_id === null || !groupIds.has(entry.project.group_id)
        : entry.project.group_id === id,
    );
  const sections: ProjectSection[] = ownGroups.map((group) => ({
    group,
    projects: inGroup(group.id),
  }));
  const ungrouped = inGroup(null);
  if (ungrouped.length > 0) sections.push({ group: null, projects: ungrouped });
  return {
    sections,
    total: entries.length,
    archived: entries.filter((entry) => entry.status === 'archived').length,
  };
}

export interface ItemNode {
  item: ProjectItemRow;
  status: ItemStatus | null;
  /** Its subtasks at every depth, each under its parent. */
  children: ItemNode[];
  /** Of its direct subtasks; NULL without any. */
  progress: Progress | null;
}

const isOpenItem = (status: ItemStatus | null) => status === null || !isClosedStatus(status);

/** Open ones first, by priority (NULL after 4, F4.2 Behavior 4), then in the owner's order. */
function byPriority(a: ItemNode, b: ItemNode): number {
  const priority = comparePriority(
    a.item.priority as ItemPriority | null,
    b.item.priority as ItemPriority | null,
  );
  return priority === 0 ? bySortKey(a.item, b.item) : priority;
}

/**
 * The items of a project as a tree (F4.2 Behavior 6): the top-level items split into open and closed (done or
 * cancelled), and under each its subtasks. An item of the project whose parent is not in it shows at the top level: it is
 * in the project, though it counts in the progress of its parent's project.
 */
export function buildProjectItems(
  items: readonly ProjectItemRow[],
  projectId: string,
): { open: ItemNode[]; closed: ItemNode[] } {
  const children = new Map<string, ProjectItemRow[]>();
  for (const item of items) {
    if (item.parent_item_id === null) continue;
    children.set(item.parent_item_id, [...(children.get(item.parent_item_id) ?? []), item]);
  }
  const tree = treeItemsOf(items);
  const inProject = items.filter((item) => item.project_id === projectId);
  const ids = new Set(inProject.map((item) => item.id));
  const seen = new Set<string>();
  const nodeOf = (item: ProjectItemRow): ItemNode => {
    seen.add(item.id);
    const own = (children.get(item.id) ?? []).filter((child) => !seen.has(child.id));
    return {
      item,
      status: itemStatusOf(item),
      children: own.map(nodeOf).sort(byPriority),
      // Of its direct subtasks, wherever their project is.
      progress: own.length > 0 ? subtaskProgress(tree, item.id) : null,
    };
  };
  const roots = inProject
    .filter((item) => item.parent_item_id === null || !ids.has(item.parent_item_id))
    .map(nodeOf)
    .sort(byPriority);
  return {
    open: roots.filter((node) => isOpenItem(node.status)),
    closed: roots.filter((node) => !isOpenItem(node.status)),
  };
}

/**
 * The open items of the project, subtasks included, that a project being done asks about (F4.2 Behavior 1: "فيه 3
 * حاجات لسه مفتوحة — أقفلهم ولا أنقلهم؟"). Notes and other items without a status are not open work.
 */
export const openItemsOf = (
  items: readonly ProjectItemRow[],
  projectId: string,
): ProjectItemRow[] =>
  items.filter((item) => {
    const status = itemStatusOf(item);
    return item.project_id === projectId && status !== null && !isClosedStatus(status);
  });

/** What moves with the project to another workspace: every live item in it (F4.2-AC3, "12 حاجة هتتنقل"). */
export const movingItemsOf = (items: readonly ProjectItemRow[], projectId: string): number =>
  items.filter((item) => item.project_id === projectId).length;

/** A status change the screens offer (F4.2 Behavior 1): reopening is always to `active`. */
export type ProjectAction = 'pause' | 'resume' | 'done' | 'archive' | 'reopen';

const ACTION_STATUS: Readonly<Record<ProjectAction, ProjectStatus>> = {
  pause: 'paused',
  resume: 'active',
  done: 'done',
  archive: 'archived',
  reopen: 'active',
};

export const statusOfAction = (action: ProjectAction): ProjectStatus => ACTION_STATUS[action];

/** The actions of a project in its status, each one a transition `project.setStatus` accepts. */
export function actionsOf(status: ProjectStatus): ProjectAction[] {
  const actions: Record<ProjectStatus, ProjectAction[]> = {
    active: ['pause', 'done', 'archive'],
    paused: ['resume', 'archive'],
    done: ['reopen', 'archive'],
    archived: ['reopen'],
  };
  return actions[status].filter((action) => canChangeProjectStatus(status, statusOfAction(action)));
}
