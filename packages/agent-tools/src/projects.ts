// SPDX-License-Identifier: AGPL-3.0-only
// The project tools of the agent, server half (E3 F3.2 Behavior 2, E4 F4.2 Behavior 1, T4.2-11). The writes run the
// commands of the screens: `project.create` (at the end of the business's list, as `appendSortKey` of the screens puts
// it), `project.update` and `project.setStatus` (archiving is bulk), and `project.move` (bulk, with the count of the
// items that go on the owner's card, F4.2-AC3).
import {
  appendSortKey,
  CommandError,
  createProject,
  isClosedStatus,
  itemStatusSchema,
  type Json,
  moveProject,
  type ProjectStatus,
  projectStatusSchema,
  type Row,
  setProjectStatus,
  updateProject,
} from '@dawwen/core';
import { callOf, defineTool, type QueryContext } from './define.js';
import { entityRef } from './executor/handles.js';
import {
  createProjectSchema,
  listProjectsSchema,
  moveProjectSchema,
  OPEN_PROJECT_STATUSES,
  PROJECT_UPDATE_FIELDS,
  PROJECTS_LIST_LIMIT,
  updateProjectSchema,
} from './schema/projects.js';

const text = (value: Json | undefined): string => (typeof value === 'string' ? value : '');
const textOrNull = (value: Json | undefined): string | null =>
  typeof value === 'string' ? value : null;
const isLive = (row: Row | undefined): row is Row =>
  row !== undefined && row['deleted_at'] === null;
/** Bytewise, as sort keys and ids compare (`sortKeySchema`). */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Lists in the order the screens show them: by `sort_key`, then by id. */
const bySortKey = (a: Row, b: Row) =>
  compare(text(a['sort_key']), text(b['sort_key'])) || compare(text(a['id']), text(b['id']));

/** A project as `projects.list` found it. */
export interface ListedProject {
  project: Row;
  group: string | null;
  open: number;
  done: number;
}

/** Open and done items: a cancelled item is neither (progress = done / (total − cancelled), F4.2 Behavior 6). */
function countItems(items: readonly Row[]): { open: number; done: number } {
  let open = 0;
  let done = 0;
  for (const item of items) {
    const status = itemStatusSchema.safeParse(item['status']).data;
    if (status === 'done') done += 1;
    else if (status === undefined || !isClosedStatus(status)) open += 1;
  }
  return { open, done };
}

/**
 * The live projects of the tenant, or of one business, with the given statuses: each business's projects in the order
 * of its list, at most `PROJECTS_LIST_LIMIT`.
 */
export async function listProjects(
  { find }: Pick<QueryContext, 'find'>,
  workspaceId: string | null,
  statuses: readonly ProjectStatus[],
): Promise<ListedProject[]> {
  const rows = await find(
    'projects',
    workspaceId === null ? { deleted_at: null } : { workspace_id: workspaceId, deleted_at: null },
  );
  const live = new Set(
    (await find('workspaces', { deleted_at: null })).map((row) => text(row['id'])),
  );
  const chosen = rows
    .filter((row) => live.has(text(row['workspace_id'])))
    .filter((row) => statuses.includes(projectStatusSchema.parse(row['status'])))
    .sort((a, b) => compare(text(a['workspace_id']), text(b['workspace_id'])) || bySortKey(a, b))
    .slice(0, PROJECTS_LIST_LIMIT);
  const groups = new Map<string, string>();
  for (const group of await find('project_groups', { deleted_at: null })) {
    groups.set(text(group['id']), text(group['name']));
  }
  const listed: ListedProject[] = [];
  for (const project of chosen) {
    const items = await find('items', { project_id: text(project['id']), deleted_at: null });
    listed.push({
      project,
      group: groups.get(text(project['group_id'])) ?? null,
      ...countItems(items),
    });
  }
  return listed;
}

export const listProjectsTool = defineTool(listProjectsSchema, {
  query: (context, { workspace_id, statuses }) =>
    listProjects(context, workspace_id, statuses ?? OPEN_PROJECT_STATUSES),
  project: (listed) => ({
    projects: listed.map(({ project, group, open, done }) => ({
      h: entityRef('project', text(project['id'])),
      name: text(project['name']),
      status: text(project['status']),
      business: entityRef('workspace', text(project['workspace_id'])),
      group,
      target_date: textOrNull(project['target_date']),
      items: { open, done },
    })),
  }),
});

/** The id of the row a command made: the change with no `before`. */
const createdIn = (
  changes: readonly { entity_type: string; entity_id: string; before: unknown }[],
  table: string,
) => changes.find(({ entity_type, before }) => entity_type === table && before === null)?.entity_id;

export const createProjectTool = defineTool(createProjectSchema, {
  command: createProject,
  also: [updateProject],
  args: async ({ workspace_id, name, description, target_date }, context) => {
    const workspaceId = workspace_id ?? context.workspaceId;
    // A conversation over every business names none: the model must say which one.
    if (workspaceId === null) throw new CommandError('E_INVALID_ARGS', ['workspace_id']);
    // At the end of the business's list. A list whose keys grew too long gets new keys first, one `project.update`
    // each, in the same action group.
    const list = (await context.find('projects', { workspace_id: workspaceId, deleted_at: null }))
      .sort(bySortKey)
      .map((row) => ({ id: text(row['id']), sort_key: text(row['sort_key']) }));
    const { sort_key, changes } = appendSortKey(list);
    return [
      ...changes.map((change) =>
        callOf(updateProject, { id: change.id, patch: { sort_key: change.sort_key } }),
      ),
      {
        id: context.newId(),
        workspace_id: workspaceId,
        name,
        description,
        target_date,
        sort_key,
      },
    ];
  },
  project: ({ changes }) => {
    const id = createdIn(changes, 'projects');
    return id === undefined ? { created: null } : { created: entityRef('project', id) };
  },
});

export const updateProjectTool = defineTool(updateProjectSchema, {
  command: updateProject,
  also: [setProjectStatus],
  args: (input) => {
    const patch: Record<string, string | null> = {};
    for (const field of PROJECT_UPDATE_FIELDS) {
      const value = input[field];
      if (value === null) continue;
      // "" clears a field that may be empty; the name never is (the schema refuses "").
      patch[field] = value === '' ? null : value;
    }
    return [
      ...(Object.keys(patch).length > 0 ? [{ id: input.project_id, patch }] : []),
      ...(input.status === null
        ? []
        : [callOf(setProjectStatus, { id: input.project_id, status: input.status })]),
    ];
  },
  project: ({ changes }, { project_id }) => ({
    updated: entityRef('project', project_id),
    fields: [
      ...new Set(
        changes
          .filter(({ entity_type }) => entity_type === 'projects')
          .flatMap(({ after }) => Object.keys(after)),
      ),
    ].sort(),
  }),
});

export const moveProjectTool = defineTool(moveProjectSchema, {
  command: moveProject,
  args: ({ project_id, workspace_id }) => [{ id: project_id, workspace_id }],
  // No count of items: the changes, which a replay projects again, hold only the moved column, so they cannot tell the
  // deleted items (which go too, staying in their project) from the live ones. The card counted the live ones.
  project: (_result, { project_id, workspace_id }) => ({
    moved: entityRef('project', project_id),
    to: entityRef('workspace', workspace_id),
  }),
  // F4.2-AC3: "12 حاجة هتتنقل". The deleted items go too, but the owner counts the ones they see.
  card: async ({ get, find }, { project_id, workspace_id }) => {
    const project = await get('projects', project_id);
    const items = isLive(project)
      ? (await find('items', { project_id, deleted_at: null })).length
      : 0;
    return {
      kind: 'move_project',
      project_id,
      name: textOrNull(project?.['name']),
      from_workspace_id: textOrNull(project?.['workspace_id']),
      to_workspace_id: workspace_id,
      items,
    };
  },
});

export const PROJECT_TOOLS = [
  listProjectsTool,
  createProjectTool,
  updateProjectTool,
  moveProjectTool,
] as const;
