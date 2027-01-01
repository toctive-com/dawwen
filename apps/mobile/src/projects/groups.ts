// SPDX-License-Identifier: AGPL-3.0-only
// What the group manager of a workspace shows and plans (E4 F4.2 Behavior 2, T4.2-09), as pure functions of the rows
// the device has synced: the groups in their order with how many projects each has, the projects with their group, the
// keys of a move or a new group, and which projects the undo of a delete puts back.
import { appendSortKey, moveSortKeys, type SortKeyChange } from '@dawwen/core';
import { type GroupRow, projectStatusOf, type ProjectRow } from './model';

const bySortKey = <Row extends { sort_key: string; id: string }>(a: Row, b: Row) =>
  a.sort_key === b.sort_key ? (a.id < b.id ? -1 : 1) : a.sort_key < b.sort_key ? -1 : 1;

export interface GroupEntry {
  group: GroupRow;
  /** Projects of the workspace in it, archived ones too: a delete ungroups them all. */
  projects: number;
}

/** The groups of the workspace in the owner's order. */
export function groupsOf(
  groups: readonly GroupRow[],
  projects: readonly ProjectRow[],
  workspaceId: string,
): GroupEntry[] {
  return groups
    .filter((group) => group.workspace_id === workspaceId)
    .sort(bySortKey)
    .map((group) => ({
      group,
      projects: projects.filter(
        (project) => project.workspace_id === workspaceId && project.group_id === group.id,
      ).length,
    }));
}

/** The projects that can be put in a group: those of the workspace that are not archived, in the owner's order. */
export const groupableProjectsOf = (
  projects: readonly ProjectRow[],
  workspaceId: string,
): ProjectRow[] =>
  projects
    .filter(
      (project) => project.workspace_id === workspaceId && projectStatusOf(project) !== 'archived',
    )
    .sort(bySortKey);

/** The key of a new group, after the last one; `changes` when the list had to be rebalanced first. */
export const newGroupKey = (
  ordered: readonly GroupRow[],
): { sort_key: string; changes: SortKeyChange[] } => appendSortKey(ordered);

/** The keys that move the group at `index` one place up or down; none at either end. */
export function moveGroupKeys(
  ordered: readonly GroupRow[],
  index: number,
  by: -1 | 1,
): SortKeyChange[] {
  const to = index + by;
  if (index < 0 || to < 0 || to >= ordered.length) return [];
  return moveSortKeys(ordered, index, to);
}

/**
 * The projects that `project_group.delete` takes out of the group: every live one of it, archived ones too. The undo
 * restores the group and puts each back.
 */
export const projectsInGroup = (projects: readonly ProjectRow[], groupId: string): string[] =>
  projects.filter((project) => project.group_id === groupId).map((project) => project.id);
