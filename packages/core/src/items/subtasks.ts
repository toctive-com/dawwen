// SPDX-License-Identifier: AGPL-3.0-only
// Subtasks (E4 F4.2 Behavior 6, T4.2-05): an item under a parent item through `items.parent_item_id`, at most
// `ITEM_DEPTH_MAX` levels under its top item. A subtask is made under its parent with the parent's workspace and project
// (`items.createSubtask`), moved under another parent or out of it (`items.setParent`), and completed with the rest of
// its tree when the owner answers "أخلّص الباقي؟" (`items.complete {subtasks: true}`, in commands.ts). The prompts and
// the progress are pure functions of the rows that a screen reads.
//
// Locks. A command that puts an item under a parent locks the parent and every ancestor of it, with the item, in the
// order of their ids (after the parent's project, for a new row). So two commands whose trees meet hold a row in
// common and run one after the other: two moves that together would make a cycle, or nest deeper than the limit, each
// hold the other's item; a move and a new subtask under its tree both hold the moved item; a move under an item and the
// completion of that item's tree both hold that item. The ancestors are read once without a lock; if they changed by
// the time they are held, the command refuses with `E_NOT_FOUND` (the code of a row that changed under it), as
// `items.split` does, instead of locking a row out of order.
import { z } from 'zod';
import {
  type AnyCommand,
  type CommandContext,
  defineCommand,
  type Inverse,
} from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { type ItemStatus, type ItemType, itemStatusSchema } from '../enums.js';
import { idSchema } from '../ids.js';
import { hasStatus, ITEM_DEPTH_MAX } from '../items.js';
import { sortKeySchema } from '../workspace-commands.js';
import { deleteItem, itemBodySchema, itemTitleSchema } from './commands.js';
import { isClosedStatus } from './status-machine.js';
import { idOf } from './tree.js';

const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** The parent and its ancestors, nearest first, as far as `walkUp` went. */
interface Ancestry {
  ids: string[];
  rows: Row[];
  /** The parent of the last row walked: not null when the chain goes on above it. */
  beyond: string | null;
}

/**
 * Walks up from `from` through `parent_item_id`, at most `ITEM_DEPTH_MAX + 1` rows: a new subtask under a parent with
 * that many rows above and including it would be too deep already. Stops at `stop`, the item that is moved, when the
 * parent is in its own tree.
 */
async function walkUp(
  read: (id: string) => Promise<Row | undefined>,
  from: string,
  stop?: string,
): Promise<Ancestry> {
  const ancestry: Ancestry = { ids: [], rows: [], beyond: null };
  let next: string | null = from;
  while (next !== null && ancestry.ids.length <= ITEM_DEPTH_MAX) {
    // A row that is not there is a parent that is not there: the foreign key keeps every ancestor.
    const row = await read(next);
    if (!row) throw new CommandError('E_NOT_FOUND', ['parent_item_id']);
    ancestry.ids.push(next);
    ancestry.rows.push(row);
    if (next === stop) return ancestry;
    next = idOf(row['parent_item_id']);
    // Rows that point at each other in a circle cannot be written by these commands; stop all the same.
    if (next !== null && ancestry.ids.includes(next)) break;
  }
  ancestry.beyond = next;
  return ancestry;
}

/**
 * Locks `parent` with its ancestors and the `others` in the order of their ids, after a first walk without a lock, and
 * walks again under the locks. A chain that reaches a row that is not held, because it changed in between, is refused
 * (see the top of the file).
 */
async function lockAncestry(
  context: CommandContext,
  parent: string,
  others: readonly string[],
  stop?: string,
): Promise<{ ancestry: Ancestry; locked: ReadonlyMap<string, Row | undefined> }> {
  const seen = await walkUp((id) => context.get('items', id), parent, stop);
  const locked = new Map<string, Row | undefined>();
  for (const id of [...new Set([...seen.ids, ...others])].sort()) {
    locked.set(id, await context.lock('items', id));
  }
  const held = (id: string) => {
    if (!locked.has(id)) throw new CommandError('E_NOT_FOUND', ['parent_item_id']);
    return Promise.resolve(locked.get(id));
  };
  // Every row of the chain as it is now is held, or the walk refused: a chain that only got shorter goes on.
  return { ancestry: await walkUp(held, parent, stop), locked };
}

/** How many levels of items are under `id`, deleted ones too: a restore brings them back where they were. */
async function heightOf(context: CommandContext, id: string): Promise<number> {
  let level = [id];
  const seen = new Set(level);
  for (let height = 0; ; height += 1) {
    const next: string[] = [];
    for (const one of level) {
      for (const child of await context.find('items', { parent_item_id: one })) {
        const childId = child['id'] as string;
        if (!seen.has(childId)) {
          seen.add(childId);
          next.push(childId);
        }
      }
    }
    // Deeper than the limit already: no parent can hold it, so no need to count further.
    if (next.length === 0 || height > ITEM_DEPTH_MAX) return height;
    level = next;
  }
}

/**
 * Refuses a parent that cannot hold an item with `height` levels under it: one that is gone, one without a status (only
 * tasks and follow-ups have subtasks, F4.2 Behavior 8 "Subtasks"), the item itself or one of its subtasks, or one so
 * deep that the item would be more than `ITEM_DEPTH_MAX` levels under its top item.
 */
function assertParent(ancestry: Ancestry, height: number, item?: string): Row {
  const [parent] = ancestry.rows;
  if (!parent || parent['deleted_at'] !== null) {
    throw new CommandError('E_NOT_FOUND', ['parent_item_id']);
  }
  if (!hasStatus(parent['type'] as ItemType)) {
    throw new CommandError('E_ITEM_PARENT', ['parent_item_id', 'type']);
  }
  if (item !== undefined && ancestry.ids.includes(item)) {
    throw new CommandError('E_ITEM_PARENT', ['parent_item_id', 'cycle']);
  }
  if (ancestry.beyond !== null || ancestry.ids.length + height > ITEM_DEPTH_MAX) {
    throw new CommandError('E_ITEM_PARENT', ['parent_item_id', 'depth']);
  }
  return parent;
}

/**
 * A new subtask under an item (F4.2 Behavior 6): a task in the workspace and the project of its parent, which it takes
 * on creation and does not follow afterwards ("Subtask moved to another project: allowed; parent link kept"). The add-
 * subtask row of the item screen and "حوّلها لمهام فرعية" (T4.2-18, with `status: 'done'` for a checked line) make them.
 */
export const createSubtask = defineCommand({
  name: 'items.createSubtask',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** The id of the new item, from the device. Ids in lower case, as every id that is compared with a stored one. */
    id: idSchema,
    parent_item_id: idSchema,
    title: itemTitleSchema,
    body: itemBodySchema.optional(),
    /** Missing: `todo`. `done` sets the moment of completion. */
    status: itemStatusSchema.optional(),
    sort_key: sortKeySchema,
  }),
  touches: {
    items: [
      'workspace_id',
      'project_id',
      'parent_item_id',
      'type',
      'title',
      'body',
      'status',
      'completed_at',
      'sort_key',
    ],
  },
  run: async (context, { id, parent_item_id, title, body = '', status = 'todo', sort_key }) => {
    // The new row points at the parent's project: its insert takes a share lock of the project, so the project is
    // locked first, as the project commands do (project, then items), and must still be the parent's once the parent
    // is held.
    const seen = await context.get('items', parent_item_id);
    if (!seen || seen['deleted_at'] !== null) {
      throw new CommandError('E_NOT_FOUND', ['parent_item_id']);
    }
    const project = idOf(seen['project_id']);
    if (project !== null) await context.lock('projects', project);
    const { ancestry } = await lockAncestry(context, parent_item_id, []);
    const parent = assertParent(ancestry, 0);
    const nowProject = idOf(parent['project_id']);
    if (nowProject !== null && nowProject !== project) {
      throw new CommandError('E_NOT_FOUND', ['parent_item_id']);
    }
    // After the reads: an item of another tenant is not found, whatever the new id is.
    if (id === parent_item_id) throw new CommandError('E_INVALID_ARGS', ['id']);
    await context.insert('items', {
      id,
      workspace_id: parent['workspace_id'] ?? null,
      project_id: nowProject,
      parent_item_id,
      type: 'task',
      title,
      body,
      status,
      completed_at: status === 'done' ? context.now : null,
      sort_key,
    });
  },
  // Deleted softly, as a new item of a split: the undo of the undo brings it back.
  invert: ({ entity_id }): Inverse => inverse(deleteItem, { id: entity_id }),
});

/**
 * Puts an item under another parent, or makes it a top item with `null` (the parent chip, F4.2 Behavior 7). The item
 * keeps its project; a new parent must be in its workspace. Refused with `E_ITEM_PARENT` when the parent has no status,
 * is the item or one of its subtasks, or would put a part of the item's tree more than `ITEM_DEPTH_MAX` levels down.
 *
 * A link across workspaces can exist all the same: `project.move` takes a subtask to another workspace when its parent
 * left the project before. The undo of a move gives such a link back (`restore`), so only the workspace rule is left
 * out there; the depth and the cycle are checked as for any move.
 */
export const setParent = defineCommand({
  name: 'items.setParent',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    parent_item_id: idSchema.nullable(),
    /** Set by the undo: puts back the link that the item had, also to a parent of another workspace. */
    restore: z.literal(true).optional(),
  }),
  touches: { items: ['parent_item_id'] },
  run: async (context, { id, parent_item_id, restore = false }) => {
    let item: Row | undefined;
    if (parent_item_id === null) {
      item = await context.lock('items', id);
    } else {
      const { ancestry, locked } = await lockAncestry(context, parent_item_id, [id], id);
      item = locked.get(id);
      // Under the same parent already: no change, and nothing to check, also for a tree that grew meanwhile.
      if (item && item['deleted_at'] === null && item['parent_item_id'] !== parent_item_id) {
        // Under the lock of the item: a subtask added under its tree meanwhile holds it too.
        const parent = assertParent(ancestry, await heightOf(context, id), id);
        if (!restore && parent['workspace_id'] !== item['workspace_id']) {
          throw new CommandError('E_ITEM_PARENT', ['parent_item_id', 'workspace_id']);
        }
      }
    }
    if (!item || item['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['id']);
    await context.update('items', id, { parent_item_id });
  },
  invert: ({ entity_id, before }): Inverse | undefined =>
    before && Object.hasOwn(before, 'parent_item_id')
      ? inverse(setParent, {
          id: entity_id,
          parent_item_id: before['parent_item_id'] ?? null,
          restore: true,
        })
      : undefined,
});

// What the screens show (F4.2 Behavior 6). They read the rows; these functions decide.

/** The columns of an item that the prompts and the progress read. */
export interface TreeItem {
  id: string;
  parent_item_id: string | null;
  project_id?: string | null;
  type: ItemType;
  status: ItemStatus | null;
  deleted_at?: string | null;
}

/** A live task or follow-up: the items that have a status count, notes and the like do not. */
const counts = (item: TreeItem): item is TreeItem & { status: ItemStatus } =>
  (item.deleted_at ?? null) === null && hasStatus(item.type) && item.status !== null;

const isOpen = (item: TreeItem): boolean => counts(item) && !isClosedStatus(item.status);

/** `done / (total − cancelled)` (F4.2 Behavior 6); `ratio` is null when nothing counts. */
export interface Progress {
  done: number;
  /** Without the cancelled ones. */
  total: number;
  ratio: number | null;
}

export function progressOf(items: readonly TreeItem[]): Progress {
  const counted = items.filter(counts).filter((item) => item.status !== 'cancelled');
  const done = counted.filter((item) => item.status === 'done').length;
  return {
    done,
    total: counted.length,
    ratio: counted.length === 0 ? null : done / counted.length,
  };
}

/** The progress of an item: of its own subtasks, wherever their project is ("progress counts by parent"). */
export const subtaskProgress = (items: readonly TreeItem[], parentId: string): Progress =>
  progressOf(items.filter((item) => item.parent_item_id === parentId));

/**
 * The progress of a project: of its items that are not subtasks. A subtask counts through its parent, in the parent's
 * project, also when it was moved to another project (F4.2 edge cases).
 */
export const projectProgress = (items: readonly TreeItem[], projectId: string): Progress =>
  progressOf(
    items.filter((item) => (item.project_id ?? null) === projectId && item.parent_item_id === null),
  );

/** The open subtasks of `id` at every depth: more than none asks "أخلّص الباقي؟" before it is completed. */
export function openSubtasks(items: readonly TreeItem[], id: string): TreeItem[] {
  const children = new Map<string, TreeItem[]>();
  for (const item of items) {
    if (item.parent_item_id === null || (item.deleted_at ?? null) !== null) continue;
    children.set(item.parent_item_id, [...(children.get(item.parent_item_id) ?? []), item]);
  }
  const open: TreeItem[] = [];
  const seen = new Set([id]);
  let level = [id];
  while (level.length > 0) {
    const next = level
      .flatMap((one) => children.get(one) ?? [])
      .filter((item) => !seen.has(item.id));
    for (const item of next) seen.add(item.id);
    open.push(...next.filter(isOpen));
    level = next.map((item) => item.id);
  }
  return open;
}

/**
 * The prompt for completing `id` (F4.2 Behavior 6). Before: `complete_rest` with the number of open subtasks, which the
 * screen asks as "أخلّص الباقي؟" (yes: `items.complete {subtasks: true}`; no: the item alone). After: `complete_parent`
 * when `id` was the last open subtask of an open parent, which the screen offers to complete. Null: no prompt.
 */
export type CompletionPrompt =
  { kind: 'complete_rest'; open: number } | { kind: 'complete_parent'; parent_id: string } | null;

export function promptBeforeComplete(items: readonly TreeItem[], id: string): CompletionPrompt {
  const open = openSubtasks(items, id).length;
  return open > 0 ? { kind: 'complete_rest', open } : null;
}

/** `items` as they are before the completion of `id`. */
export function promptAfterComplete(items: readonly TreeItem[], id: string): CompletionPrompt {
  const item = items.find((one) => one.id === id);
  const parentId = item?.parent_item_id ?? null;
  if (!item || !isOpen(item) || parentId === null) return null;
  const parent = items.find((one) => one.id === parentId);
  if (!parent || !isOpen(parent)) return null;
  const othersOpen = items.some(
    (one) => one.parent_item_id === parentId && one.id !== id && isOpen(one),
  );
  return othersOpen ? null : { kind: 'complete_parent', parent_id: parentId };
}

export const SUBTASK_COMMANDS = [createSubtask, setParent] as const;
