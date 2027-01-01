// SPDX-License-Identifier: AGPL-3.0-only
// The commands of projects and their groups (E4 F4.2 Behaviors 1–2, T4.2-03). All run offline (02 §3.4.1,
// "Organization"). A project lives in one workspace, its group is of the same workspace (`projects_group_fk`), and its
// items are in its workspace too (§3.4 rule 4): so moving a project to another workspace moves its items in the same
// command, which a single undo reverts (F4.2-AC3).
import { z } from 'zod';
import {
  type AnyCommand,
  type CommandContext,
  defineCommand,
  type Inverse,
} from './commands/define.js';
import { CommandError } from './commands/errors.js';
import type { Json, Row } from './commands/repo.js';
import { type ProjectStatus, projectStatusSchema, workspaceColorSchema } from './enums.js';
import { idSchema } from './ids.js';
import { PLACE_NAME_MAX } from './items.js';
import { lockSeriesOf } from './items/occurrences.js';
import { applyTag } from './tags/commands.js';
import { sortKeySchema } from './workspace-commands.js';

const nameSchema = z.string().trim().min(1).max(PLACE_NAME_MAX);
const idOnly = z.strictObject({ id: z.uuid() });
/** More items than a project holds; the undo of a delete names one at a time. */
const RESTORE_ITEMS_MAX = 1000;

/**
 * The statuses a project may go to from each one (F4.2 Behavior 1): `active` → `paused` ⇄ `active` → `done`, `archived`
 * from any state, and reopening `done` or `archived` gives `active`. An archived project may also go back to where it
 * was, so that every step has its undo.
 */
export const PROJECT_STATUS_TRANSITIONS: Readonly<Record<ProjectStatus, readonly ProjectStatus[]>> =
  {
    active: ['paused', 'done', 'archived'],
    paused: ['active', 'archived'],
    done: ['active', 'archived'],
    archived: ['active', 'paused', 'done'],
  };

export const canChangeProjectStatus = (from: ProjectStatus, to: ProjectStatus): boolean =>
  from === to || PROJECT_STATUS_TRANSITIONS[from].includes(to);

/** What the owner edits on a project. Not its workspace (`project.move`), group, status or deletion. */
const editable = {
  name: nameSchema,
  /** Markdown. */
  description: z.string().max(10_000).nullable(),
  color: workspaceColorSchema.nullable(),
  start_date: z.iso.date().nullable(),
  target_date: z.iso.date().nullable(),
  sort_key: sortKeySchema,
};
const EDITABLE = Object.keys(editable) as (keyof typeof editable)[];
const optional = Object.fromEntries(
  Object.entries(editable).map(([field, schema]) => [field, schema.optional()]),
) as { [Field in keyof typeof editable]: z.ZodOptional<(typeof editable)[Field]> };

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** An id that a row holds. The Repo gives text for every uuid column. */
function idIn(row: Row, column = 'id'): string {
  const value = row[column];
  if (typeof value !== 'string') throw new TypeError(`${column} is no id`);
  return value;
}

/** A row that is not deleted, locked for the rest of the command. A deleted one is gone for commands (F0.10). */
async function live(context: CommandContext, table: string, id: string): Promise<Row> {
  const row = await context.lock(table, id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', [table]);
  return row;
}

/**
 * Rows in the order of their ids. `find` has no order, and the device and the server must write the same changes in the
 * same order, which the undo takes back.
 */
async function sorted(context: CommandContext, table: string, where: Record<string, Json>) {
  const rows = await context.find(table, where as Record<string, string | null>);
  return rows.sort((a, b) => (idIn(a) < idIn(b) ? -1 : 1));
}

/** Whether the group is there and not deleted: a group that is gone leaves its projects without one. */
async function isLiveGroup(context: CommandContext, id: Json | undefined): Promise<boolean> {
  if (typeof id !== 'string') return false;
  const group = await context.get('project_groups', id);
  return group !== undefined && group['deleted_at'] === null;
}

/** A group of the workspace, or none. Another workspace's group is no group of this one. */
async function groupIn(context: CommandContext, workspaceId: Json | undefined, id: string | null) {
  if (id === null) return;
  const group = await live(context, 'project_groups', id);
  if (group['workspace_id'] !== workspaceId) throw new CommandError('E_NOT_FOUND', ['group_id']);
}

/** `projects_dates_check`: ISO days compare as text. */
function checkDates(start: Json | undefined, target: Json | undefined) {
  if (typeof start === 'string' && typeof target === 'string' && start > target) {
    throw new CommandError('E_INVALID_ARGS', ['target_date']);
  }
}

// Groups (F4.2 Behavior 2): one level, ordered by `sort_key`.

export const createProjectGroup = defineCommand({
  name: 'project_group.create',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** Made by the device, so the server makes the same row (§3.4). */
    id: z.uuid(),
    workspace_id: z.uuid(),
    name: nameSchema,
    sort_key: sortKeySchema,
  }),
  touches: { project_groups: ['workspace_id', 'name', 'sort_key'] },
  run: async (context, { id, ...fields }) => {
    await live(context, 'workspaces', fields.workspace_id);
    await context.insert('project_groups', { ...fields, id });
  },
  invert: ({ entity_id }): Inverse => inverse(deleteProjectGroup, { id: entity_id }),
});

export const updateProjectGroup = defineCommand({
  name: 'project_group.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    /** Only the changed fields: a rename, a new place in the list, or both. */
    patch: z
      .strictObject({ name: nameSchema.optional(), sort_key: sortKeySchema.optional() })
      .refine((patch) => Object.keys(patch).length > 0),
  }),
  touches: { project_groups: ['name', 'sort_key'] },
  run: async (context, { id, patch }) => {
    await live(context, 'project_groups', id);
    await context.update('project_groups', id, patch);
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    before ? inverse(updateProjectGroup, { id: entity_id, patch: before }) : undefined,
});

export const deleteProjectGroup = defineCommand({
  name: 'project_group.delete',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { project_groups: ['deleted_at'], projects: ['group_id'] },
  // Ungroups its projects and never deletes them (F4.2 Behavior 2). The projects come first, so that the undo, which
  // goes backwards, brings the group back before it puts them in it again.
  run: async (context, { id }) => {
    await live(context, 'project_groups', id);
    // A deleted project keeps its group: `project.restore` leaves the group if it is gone by then.
    for (const project of await sorted(context, 'projects', { group_id: id, deleted_at: null })) {
      await context.update('projects', idIn(project), { group_id: null });
    }
    await context.update('project_groups', id, { deleted_at: context.now });
  },
  invert: ({ entity_type, entity_id, before }): Inverse | undefined => {
    if (entity_type === 'project_groups') return inverse(restoreProjectGroup, { id: entity_id });
    const group = before?.['group_id'];
    return typeof group === 'string'
      ? inverse(regroupProject, { id: entity_id, group_id: group })
      : undefined;
  },
});

export const restoreProjectGroup = defineCommand({
  name: 'project_group.restore',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { project_groups: ['deleted_at'] },
  // Its projects stay where they are now: the undo of `project_group.delete` puts them back one by one.
  run: async (context, { id }) => {
    const group = await context.lock('project_groups', id);
    if (!group) throw new CommandError('E_NOT_FOUND', ['project_groups']);
    await live(context, 'workspaces', idIn(group, 'workspace_id'));
    await context.update('project_groups', id, { deleted_at: null });
  },
  invert: ({ entity_id }): Inverse => inverse(deleteProjectGroup, { id: entity_id }),
});

// Projects (F4.2 Behavior 1).

export const createProject = defineCommand({
  name: 'project.create',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    workspace_id: z.uuid(),
    group_id: z.uuid().nullable().optional(),
    status: projectStatusSchema.optional(),
    ...optional,
    name: nameSchema,
    sort_key: sortKeySchema,
  }),
  touches: { projects: ['workspace_id', 'group_id', 'status', ...EDITABLE] },
  run: async (context, { id, ...fields }) => {
    await live(context, 'workspaces', fields.workspace_id);
    await groupIn(context, fields.workspace_id, fields.group_id ?? null);
    checkDates(fields.start_date, fields.target_date);
    await context.insert('projects', { ...fields, id });
  },
  invert: ({ entity_id }): Inverse => inverse(deleteProject, { id: entity_id }),
});

export const updateProject = defineCommand({
  name: 'project.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    /** Only the changed fields, so edits of other fields on other devices survive (§3.4 rule 2). */
    patch: z.strictObject(optional).refine((patch) => Object.keys(patch).length > 0),
  }),
  touches: { projects: EDITABLE },
  run: async (context, { id, patch }) => {
    const project = await live(context, 'projects', id);
    checkDates(
      patch.start_date === undefined ? project['start_date'] : patch.start_date,
      patch.target_date === undefined ? project['target_date'] : patch.target_date,
    );
    await context.update('projects', id, patch);
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    before ? inverse(updateProject, { id: entity_id, patch: before }) : undefined,
});

export const setProjectStatus = defineCommand({
  name: 'project.setStatus',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: z.uuid(), status: projectStatusSchema }),
  touches: { projects: ['status'] },
  // The open items of a project that is done stay as they are: the screen asks whether to close or move them (F4.2
  // Behavior 1), each with its own command.
  run: async (context, { id, status }) => {
    const project = await live(context, 'projects', id);
    const from = projectStatusSchema.parse(project['status']);
    if (!canChangeProjectStatus(from, status)) {
      throw new CommandError('E_STATUS_TRANSITION', ['status']);
    }
    await context.update('projects', id, { status });
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    typeof before?.['status'] === 'string'
      ? inverse(setProjectStatus, { id: entity_id, status: before['status'] })
      : undefined,
});

export const regroupProject = defineCommand({
  name: 'project.regroup',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    /** A group of the project's workspace, or NULL for none. */
    group_id: z.uuid().nullable(),
  }),
  touches: { projects: ['group_id'] },
  run: async (context, { id, group_id }) => {
    const project = await live(context, 'projects', id);
    await groupIn(context, project['workspace_id'], group_id);
    await context.update('projects', id, { group_id });
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    before && 'group_id' in before
      ? inverse(regroupProject, { id: entity_id, group_id: before['group_id'] ?? null })
      : undefined,
});

/**
 * Moves a project to another workspace with all its items, open, closed and deleted, in one command: a `bulk` action
 * that the screen confirms with the count first (F4.2-AC3, 02 §5.3). The project leaves its group, which belongs to the
 * old workspace, unless `group_id` names one of the new workspace. The items lose the tags of the old workspace, which
 * sit only on items of their workspace (F4.2 Behavior 5); tenant-wide tags and the parents of the items stay.
 */
export const moveProject = defineCommand({
  name: 'project.move',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    workspace_id: z.uuid(),
    /** A group of the new workspace. Missing or NULL: none. */
    group_id: z.uuid().nullable().optional(),
    /**
     * `ungroup`: a group that is deleted or gone by now leaves the project without one instead of refusing the move. The
     * undo sends it, so that moving back survives a delete of the old group in between (F4.2-AC3).
     */
    missing_group: z.literal('ungroup').optional(),
  }),
  touches: {
    projects: ['workspace_id', 'group_id'],
    items: ['workspace_id'],
    item_tags: ['deleted_at'],
  },
  // The links go first and the project before its items, so that the undo, which goes backwards, moves the project back
  // with its items, and then puts the links back on them.
  run: async (context, { id, workspace_id, group_id = null, missing_group }) => {
    const project = await live(context, 'projects', id);
    await live(context, 'workspaces', workspace_id);
    const group =
      missing_group === 'ungroup' && !(await isLiveGroup(context, group_id)) ? null : group_id;
    await groupIn(context, workspace_id, group);
    const from = project['workspace_id'];
    // The project's lock keeps its items as they are: every command that puts an item in a project or takes it out
    // locks the project first.
    const items = await sorted(context, 'items', { project_id: id });
    // Each item is locked, in the order of the ids, before its links are read. A tag goes on an item only under the
    // item's lock (`tags.apply`, `tags.merge`, after the tag's: tag, item, link), so a link added before is read here,
    // and one added after sees the new workspace: a tag of the old workspace never stays on a moved item.
    // The series among them first, with their lineages: every command locks series before occurrences (F4.3).
    // Its project is held already; another project of a lineage is not locked, so a move never waits on a second one.
    await lockSeriesOf(
      context,
      items.map((item) => idIn(item)),
      { projects: false },
    );
    for (const item of items) await context.lock('items', idIn(item));
    if (from !== workspace_id) {
      for (const item of items) {
        for (const link of await sorted(context, 'item_tags', {
          item_id: idIn(item),
          deleted_at: null,
        })) {
          const tag = await context.get('tags', idIn(link, 'tag_id'));
          if (tag?.['workspace_id'] === from) {
            await context.update('item_tags', idIn(link), { deleted_at: context.now });
          }
        }
      }
    }
    await context.update('projects', id, { workspace_id, group_id: group });
    for (const item of items) await context.update('items', idIn(item), { workspace_id });
  },
  invert: ({ entity_type, entity_id, before }): Inverse | null | undefined => {
    // An item follows its project back: alone it would leave its project's workspace.
    if (entity_type === 'items') return null;
    // The tag of the old workspace goes back on the item once both are there again.
    if (entity_type === 'item_tags') return inverse(applyTag, { link_id: entity_id });
    if (!before) return undefined;
    const back = typeof before['workspace_id'] === 'string' ? before['workspace_id'] : undefined;
    // Only the group changed: a move inside the workspace.
    if (!back)
      return inverse(regroupProject, { id: entity_id, group_id: before['group_id'] ?? null });
    return inverse(moveProject, {
      id: entity_id,
      workspace_id: back,
      group_id: before['group_id'] ?? null,
      missing_group: 'ungroup',
    });
  },
});

/**
 * A soft delete (F0.5 Recently deleted): the items stay in the workspace without a project, in its "بدون مشروع"
 * bucket (F4.2 "Edge cases"). They come first, so that the undo brings the project back before it puts them in it.
 */
export const deleteProject = defineCommand({
  name: 'project.delete',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { projects: ['deleted_at'], items: ['project_id'] },
  run: async (context, { id }) => {
    await live(context, 'projects', id);
    for (const item of await sorted(context, 'items', { project_id: id })) {
      await context.update('items', idIn(item), { project_id: null });
    }
    await context.update('projects', id, { deleted_at: context.now });
  },
  invert: ({ entity_type, entity_id, before }): Inverse | undefined => {
    if (entity_type === 'projects') return inverse(restoreProject, { id: entity_id });
    const project = before?.['project_id'];
    return typeof project === 'string'
      ? inverse(restoreProject, { id: project, item_ids: [entity_id] })
      : undefined;
  },
});

export const restoreProject = defineCommand({
  name: 'project.restore',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
    /**
     * Items to put back in it: the undo of a delete names each one. An item that has got another project since, or is in
     * another workspace now, stays where it is.
     */
    item_ids: z.array(z.uuid()).max(RESTORE_ITEMS_MAX).optional(),
    /**
     * Only put the items back, and only in a live project: the undo of `project.removeItems`, which must not bring back
     * a project that was deleted after it.
     */
    only_items: z.literal(true).optional(),
  }),
  touches: { projects: ['deleted_at', 'group_id'], items: ['project_id'] },
  run: async (context, { id, item_ids = [], only_items }) => {
    const project = await context.lock('projects', id);
    if (!project) throw new CommandError('E_NOT_FOUND', ['projects']);
    if (only_items && project['deleted_at'] !== null) return;
    await live(context, 'workspaces', idIn(project, 'workspace_id'));
    // A group deleted while the project was deleted did not ungroup it (`project_group.delete`): it leaves it now.
    const group = project['group_id'];
    if (!only_items) {
      await context.update('projects', id, {
        deleted_at: null,
        group_id: group === null || (await isLiveGroup(context, group)) ? group : null,
      });
    }
    for (const itemId of [...new Set(item_ids)].sort()) {
      const item = await context.lock('items', itemId);
      if (item?.['project_id'] === null && item['workspace_id'] === project['workspace_id']) {
        await context.update('items', itemId, { project_id: id });
      }
    }
  },
  // Deleting the project again takes its items out of it too. An item alone leaves it with `project.removeItems`, also
  // when the project was live already and the restore changed only items.
  invert: ({ entity_type, entity_id, after }): Inverse | undefined => {
    if (entity_type === 'projects') return inverse(deleteProject, { id: entity_id });
    return typeof after['project_id'] === 'string'
      ? inverse(removeProjectItems, { id: after['project_id'], item_ids: [entity_id] })
      : undefined;
  },
});

/**
 * Takes items out of a project into the workspace's "بدون مشروع" bucket, as `project.delete` does with all of them: the
 * undo of putting them back with `project.restore`. An item of another project or none stays as it is.
 */
export const removeProjectItems = defineCommand({
  name: 'project.removeItems',
  v: 1,
  clientCallable: true,
  // In lower case: `id` is compared with the project of each item, as the server and the device write it.
  args: z.strictObject({ id: idSchema, item_ids: z.array(idSchema).min(1).max(RESTORE_ITEMS_MAX) }),
  touches: { items: ['project_id'] },
  run: async (context, { id, item_ids }) => {
    if (!(await context.lock('projects', id))) throw new CommandError('E_NOT_FOUND', ['projects']);
    for (const itemId of [...new Set(item_ids)].sort()) {
      const item = await context.lock('items', itemId);
      if (item?.['project_id'] === id) await context.update('items', itemId, { project_id: null });
    }
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    typeof before?.['project_id'] === 'string'
      ? inverse(restoreProject, {
          id: before['project_id'],
          item_ids: [entity_id],
          only_items: true,
        })
      : undefined,
});

export const PROJECT_COMMANDS = [
  createProjectGroup,
  updateProjectGroup,
  deleteProjectGroup,
  restoreProjectGroup,
  createProject,
  updateProject,
  setProjectStatus,
  regroupProject,
  moveProject,
  deleteProject,
  restoreProject,
  removeProjectItems,
] as const;
