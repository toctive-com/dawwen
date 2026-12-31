// SPDX-License-Identifier: AGPL-3.0-only
// The project list and the project page (E4 F4.2, T4.2-07) without SQLite: groups, progress, the item tree, and the
// actions each status offers. The screens are tested in projects.test.tsx.
import {
  canChangeProjectStatus,
  PROJECT_STATUS_TRANSITIONS,
  progressOf,
  projectProgress,
  type ProjectStatus,
  subtaskProgress,
} from '@dawwen/core';
import {
  actionsOf,
  buildProjectItems,
  buildProjectList,
  type GroupRow,
  movingItemsOf,
  openItemsOf,
  type ProjectItemRow,
  type ProjectRow,
  statusOfAction,
  treeItemsOf,
} from '../src/projects/model';

const W = 'w-kitchen';
const OTHER = 'w-studio';

const project = (id: string, fields: Partial<ProjectRow> = {}): ProjectRow => ({
  id,
  workspace_id: W,
  group_id: null,
  goal_id: null,
  name: id,
  status: 'active',
  sort_key: id,
  ...fields,
});

const group = (id: string, sort_key: string, workspace_id = W): GroupRow => ({
  id,
  workspace_id,
  name: id,
  sort_key,
});

const item = (id: string, fields: Partial<ProjectItemRow> = {}): ProjectItemRow => ({
  id,
  workspace_id: W,
  project_id: 'p-branch',
  parent_item_id: null,
  type: 'task',
  title: id,
  status: 'todo',
  priority: null,
  sort_key: id,
  ...fields,
});

describe('progress of the synced rows, with the functions of core (T4.2-05)', () => {
  test('is done / (total − cancelled); items without a status, or of an unknown kind, do not count', () => {
    expect(
      progressOf(
        treeItemsOf([
          item('a', { status: 'done' }),
          item('b', { status: 'todo' }),
          item('c', { status: 'cancelled' }),
          item('d', { type: 'note', status: null }),
          item('e', { type: 'later-kind', status: 'done' }),
          item('f', { status: 'unknown-status' }),
        ]),
      ),
    ).toEqual({ done: 1, total: 2, ratio: 0.5 });
  });

  test('a project counts its top-level items; a subtask counts through its parent, also in another project', () => {
    const items = treeItemsOf([
      item('parent', { status: 'todo' }),
      item('sub-1', { parent_item_id: 'parent', status: 'done' }),
      item('sub-2', { parent_item_id: 'parent', project_id: 'p-other', status: 'done' }),
      item('done', { status: 'done' }),
    ]);
    expect(projectProgress(items, 'p-branch')).toEqual({ done: 1, total: 2, ratio: 0.5 });
    expect(projectProgress(items, 'p-other')).toEqual({ done: 0, total: 0, ratio: null });
    expect(subtaskProgress(items, 'parent')).toEqual({ done: 2, total: 2, ratio: 1 });
  });

  test('a subtask whose parent is deleted is top-level: listed, counted in progress and in the done prompt alike', () => {
    // items.delete does not take the subtasks with it, and PROJECT_ITEMS_QUERY reads no deleted row.
    const rows = [
      item('orphan-open', { parent_item_id: 'deleted-parent', status: 'todo' }),
      item('orphan-done', { parent_item_id: 'deleted-parent', status: 'done' }),
    ];
    const tree = buildProjectItems(rows, 'p-branch');
    expect(tree.open.map((node) => node.item.id)).toEqual(['orphan-open']);
    expect(tree.closed.map((node) => node.item.id)).toEqual(['orphan-done']);
    expect(projectProgress(treeItemsOf(rows), 'p-branch')).toEqual({
      done: 1,
      total: 2,
      ratio: 0.5,
    });
    expect(openItemsOf(rows, 'p-branch').map((row) => row.id)).toEqual(['orphan-open']);
  });
});

describe('the project list of a workspace', () => {
  const groups = [group('g-marketing', 'b'), group('g-branches', 'a'), group('g-else', 'a', OTHER)];
  const projects = [
    project('p-branch', { group_id: 'g-branches', sort_key: 'b' }),
    project('p-opening', { group_id: 'g-branches', sort_key: 'a' }),
    project('p-ads', { group_id: 'g-marketing' }),
    project('p-loose', { sort_key: 'z' }),
    project('p-gone-group', { group_id: 'g-deleted', sort_key: 'y' }),
    project('p-old', { status: 'archived' }),
    project('p-elsewhere', { workspace_id: OTHER }),
  ];

  test('groups in their order, projects in theirs, then the projects of no group', () => {
    const list = buildProjectList({
      workspaceId: W,
      projects,
      groups,
      items: [item('a', { status: 'done' }), item('b')],
      showArchived: false,
    });
    expect(
      list.sections.map((section) => [
        section.group?.id ?? null,
        section.projects.map((entry) => entry.project.id),
      ]),
    ).toEqual([
      ['g-branches', ['p-opening', 'p-branch']],
      ['g-marketing', ['p-ads']],
      [null, ['p-gone-group', 'p-loose']],
    ]);
    expect(list.total).toBe(6);
    expect(list.archived).toBe(1);
    const branch = list.sections[0]?.projects[1];
    expect(branch?.progress).toEqual({ done: 1, total: 2, ratio: 0.5 });
  });

  test('archived projects show on request, in their group or none', () => {
    const list = buildProjectList({
      workspaceId: W,
      projects,
      groups,
      items: [],
      showArchived: true,
    });
    expect(list.sections.at(-1)?.projects.map((entry) => entry.project.id)).toContain('p-old');
    expect(list.sections.at(-1)?.projects.find((e) => e.project.id === 'p-old')?.status).toBe(
      'archived',
    );
  });

  test('a group with no project still shows; no section is made for no group without projects', () => {
    const list = buildProjectList({
      workspaceId: OTHER,
      projects: [],
      groups,
      items: [],
      showArchived: false,
    });
    expect(list.sections).toEqual([{ group: groups[2], projects: [] }]);
    expect(list.total).toBe(0);
  });

  test('an unknown status reads as active', () => {
    const list = buildProjectList({
      workspaceId: W,
      projects: [project('p-x', { status: 'later' })],
      groups: [],
      items: [],
      showArchived: false,
    });
    expect(list.sections[0]?.projects[0]?.status).toBe('active');
  });
});

describe('the items of a project', () => {
  const items = [
    item('low', { priority: 4, sort_key: 'a' }),
    item('urgent', { priority: 1, sort_key: 'z' }),
    item('unset', { priority: null, sort_key: 'b' }),
    item('sub-done', { parent_item_id: 'urgent', status: 'done' }),
    item('sub-open', { parent_item_id: 'urgent', status: 'todo' }),
    item('sub-sub', { parent_item_id: 'sub-open', status: 'todo' }),
    item('finished', { status: 'done' }),
    item('dropped', { status: 'cancelled' }),
    item('note', { type: 'note', status: null }),
    item('orphan', { parent_item_id: 'elsewhere-parent' }),
    item('elsewhere', { project_id: 'p-other' }),
  ];

  test('open first by priority (unset after 4), closed after, subtasks under their parent', () => {
    const { open, closed } = buildProjectItems(items, 'p-branch');
    expect(open.map((node) => node.item.id)).toEqual(['urgent', 'low', 'unset', 'note', 'orphan']);
    expect(closed.map((node) => node.item.id)).toEqual(['dropped', 'finished']);
    const urgent = open[0];
    expect(urgent?.children.map((node) => node.item.id)).toEqual(['sub-done', 'sub-open']);
    expect(urgent?.progress).toEqual({ done: 1, total: 2, ratio: 0.5 });
    expect(urgent?.children[1]?.children.map((node) => node.item.id)).toEqual(['sub-sub']);
    expect(open.find((node) => node.item.id === 'low')?.progress).toBeNull();
  });

  test('the done prompt counts open work only, subtasks included; the move counts every item', () => {
    expect(
      openItemsOf(items, 'p-branch')
        .map((row) => row.id)
        .sort(),
    ).toEqual(['low', 'orphan', 'sub-open', 'sub-sub', 'unset', 'urgent']);
    expect(movingItemsOf(items, 'p-branch')).toBe(10);
  });

  test('[F4.2-AC3] twelve items in a project move with it', () => {
    const twelve = Array.from({ length: 12 }, (_, n) => item(`i-${String(n)}`));
    expect(movingItemsOf(twelve, 'p-branch')).toBe(12);
  });
});

describe('status actions', () => {
  test.each(Object.keys(PROJECT_STATUS_TRANSITIONS) as ProjectStatus[])(
    'from %s every offered action is a transition the command accepts, and reopening is to active',
    (status) => {
      const actions = actionsOf(status);
      expect(actions.length).toBeGreaterThan(0);
      for (const action of actions) {
        expect(canChangeProjectStatus(status, statusOfAction(action))).toBe(true);
        expect(statusOfAction(action)).not.toBe(status);
      }
      if (status === 'done' || status === 'archived') expect(actions[0]).toBe('reopen');
    },
  );

  test('the screens never offer to go back from archived to paused or done', () => {
    expect(actionsOf('archived')).toEqual(['reopen']);
  });
});
