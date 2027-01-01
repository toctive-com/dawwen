// SPDX-License-Identifier: AGPL-3.0-only
// What the group manager of a workspace shows and plans (E4 F4.2 Behavior 2, T4.2-09): groups in their order with their
// projects, the projects that can be grouped, the keys of a move or a new group, and what a delete ungroups.
import {
  groupableProjectsOf,
  groupsOf,
  moveGroupKeys,
  newGroupKey,
  projectsInGroup,
} from '../src/projects/groups';
import type { GroupRow, ProjectRow } from '../src/projects/model';

const KITCHEN = 'w-kitchen';
const group = (id: string, sort_key: string, workspace_id = KITCHEN): GroupRow => ({
  id,
  workspace_id,
  name: id,
  sort_key,
});
const project = (
  id: string,
  group_id: string | null,
  fields: Partial<ProjectRow> = {},
): ProjectRow => ({
  id,
  workspace_id: KITCHEN,
  group_id,
  goal_id: null,
  name: id,
  status: 'active',
  sort_key: id,
  ...fields,
});

const GROUPS = [group('g-b', 'b'), group('g-a', 'a'), group('g-other', 'a', 'w-studio')];
const PROJECTS = [
  project('p1', 'g-a'),
  project('p2', 'g-a', { status: 'archived' }),
  project('p3', null),
  project('p4', 'g-b'),
  project('p5', 'g-other', { workspace_id: 'w-studio' }),
];

test('the groups of the workspace in their order, each with its projects, archived ones too', () => {
  expect(groupsOf(GROUPS, PROJECTS, KITCHEN).map((e) => [e.group.id, e.projects])).toEqual([
    ['g-a', 2],
    ['g-b', 1],
  ]);
});

test('archived projects and those of another workspace are not offered a group', () => {
  expect(groupableProjectsOf(PROJECTS, KITCHEN).map((p) => p.id)).toEqual(['p1', 'p3', 'p4']);
});

test('a new group goes after the last one', () => {
  const ordered = groupsOf(GROUPS, PROJECTS, KITCHEN).map((e) => e.group);
  const { sort_key, changes } = newGroupKey(ordered);
  expect(changes).toEqual([]);
  expect(sort_key > 'b').toBe(true);
  expect(newGroupKey([]).sort_key.length).toBeGreaterThan(0);
});

test('a move up or down changes the keys so the order swaps; none at either end', () => {
  const ordered = groupsOf(GROUPS, PROJECTS, KITCHEN).map((e) => e.group);
  const down = moveGroupKeys(ordered, 0, 1);
  expect(down.length).toBeGreaterThan(0);
  const keyOf = (row: GroupRow) => down.find((c) => c.id === row.id)?.sort_key ?? row.sort_key;
  const [first, second] = ordered;
  expect(first && second && keyOf(first) > keyOf(second)).toBe(true);
  expect(moveGroupKeys(ordered, 0, -1)).toEqual([]);
  expect(moveGroupKeys(ordered, 1, 1)).toEqual([]);
});

test('a delete ungroups every live project of the group, archived ones too', () => {
  expect(projectsInGroup(PROJECTS, 'g-a')).toEqual(['p1', 'p2']);
  expect(projectsInGroup(PROJECTS, 'g-none')).toEqual([]);
});
