// SPDX-License-Identifier: AGPL-3.0-only
// The status and priority commands of items (E4 F4.2 Behaviors 3 and 4, T4.2-02), and the text edit, delete and
// restore that the undo of a split or a merge needs (F2.5, T2.5-06). All run offline (§3.4.1, "Items": complete,
// reopen, update, delete, restore). The same commands serve the status chip, the header checkbox and the agent's
// `items.complete` / `items.set_status` tools (02 §5.2).
import { z } from 'zod';
import {
  type AnyCommand,
  type Change,
  type CommandContext,
  defineCommand,
  type Inverse,
} from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { type ItemStatus, type ItemType, itemPrioritySchema, itemStatusSchema } from '../enums.js';
import { deterministicId, idSchema } from '../ids.js';
import { instantSchema } from '../instant.js';
import { hasStatus, ITEM_TITLE_MAX } from '../items.js';
import { lockSeriesOf, materializeNext, OCCURRENCE_TOUCHES } from './occurrences.js';
import { assertTransition, isClosedStatus } from './status-machine.js';
import { liveDescendants, lockTree } from './tree.js';

/** Ids in lower case (`idSchema`): the subtask tree compares them with the stored ones on every Repo. */
const idOnly = z.strictObject({ id: idSchema });

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** A live item, locked for the rest of the command. A deleted one is gone for commands (F4.2 edge cases). */
async function liveItem(
  context: CommandContext,
  id: string,
): Promise<{ type: ItemType; status: ItemStatus | null; row: Row }> {
  const row = await context.lock('items', id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['items']);
  return { type: row['type'] as ItemType, status: row['status'] as ItemStatus | null, row };
}

/**
 * Moves an item to `to` when the status machine allows it. Entering `done` sets `completed_at`: the moment of the run,
 * so the server's own on apply (§3.4), unless the undo of a reopen brings back the first one. Leaving it clears it.
 * Closing an occurrence of a task series makes the next one (F4.3 Behavior 3, `occurrences.ts`).
 */
async function moveStatus(
  context: CommandContext,
  id: string,
  to: ItemStatus,
  completedAt?: string,
): Promise<void> {
  // An occurrence's series first: `materializeNext` locks them, and every command locks series before occurrences.
  await lockSeriesOf(context, [id]);
  const { type, status, row } = await liveItem(context, id);
  // Staying is no change, also for a second device that did the same offline: the first moment stays.
  if (status === to) return;
  assertTransition(type, status, to);
  await context.update('items', id, {
    status: to,
    completed_at: to === 'done' ? (completedAt ?? context.now) : null,
  });
  if (status !== null && !isClosedStatus(status) && isClosedStatus(to)) {
    await materializeNext(context, row);
  }
}

/**
 * The undo of a made occurrence: a new row, or one that came back from a delete, is deleted again, with its links and
 * its override's pointer (which then points at a deleted row, as a deleted item's links do). Undefined: not one.
 */
export function invertMaterialized({
  entity_type,
  entity_id,
  before,
  after,
}: Change): Inverse | null | undefined {
  if (entity_type === 'items') {
    const made =
      before === null || (before['deleted_at'] !== undefined && after['deleted_at'] === null);
    return made ? inverse(deleteItem, { id: entity_id }) : undefined;
  }
  return ['item_tags', 'item_people', 'item_occurrence_overrides'].includes(entity_type)
    ? null
    : undefined;
}

/** The command that puts back the status (and the completion moment) of `before`, or deletes a made occurrence. */
function restoreStatus(change: Change): Inverse | null | undefined {
  const made = invertMaterialized(change);
  if (made !== undefined) return made;
  const { entity_type, entity_id, before } = change;
  if (entity_type !== 'items' || !before || typeof before['status'] !== 'string') return undefined;
  const completedAt = before['completed_at'];
  return inverse(setStatus, {
    id: entity_id,
    status: before['status'],
    ...(before['status'] === 'done' && typeof completedAt === 'string'
      ? { completed_at: completedAt }
      : {}),
  });
}

const STATUS_TOUCHES = {
  ...OCCURRENCE_TOUCHES,
  items: [...OCCURRENCE_TOUCHES.items, 'completed_at'],
} as const;

export const setStatus = defineCommand({
  name: 'items.setStatus',
  v: 1,
  clientCallable: true,
  args: z
    .strictObject({
      id: idSchema,
      status: itemStatusSchema,
      /**
       * Only with `done`: the moment to keep instead of now. The undo of a reopen sends the first one back (F4.2-AC1).
       */
      completed_at: instantSchema.optional(),
    })
    .refine((args) => args.completed_at === undefined || args.status === 'done', {
      path: ['completed_at'],
    }),
  touches: STATUS_TOUCHES,
  run: (context, { id, status, completed_at }) => moveStatus(context, id, status, completed_at),
  invert: restoreStatus,
});

export const completeTask = defineCommand({
  name: 'items.complete',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    /**
     * Also completes its open subtasks at every depth, in the same action group: the "yes" of "أخلّص الباقي؟" (F4.2
     * Behavior 6). Missing or false: the item alone, and its subtasks stay as they are.
     */
    subtasks: z.boolean().optional(),
  }),
  touches: STATUS_TOUCHES,
  run: async (context, { id, subtasks = false }) => {
    if (subtasks) {
      // The series of the tree first (an occurrence and its subtasks), as `moveStatus` would: series before items.
      await lockSeriesOf(context, [id, ...(await liveDescendants(context, id))]);
      // The tree is locked as a whole (tree.ts), so a subtask moved under it meanwhile is waited for, not left open.
      const [item, ...rest] = await lockTree(context, id);
      if (!item || item['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['items']);
      // The subtasks first: the undo reopens the item, then them.
      for (const row of rest) {
        const status = row['status'] as ItemStatus | null;
        if (status !== null && !isClosedStatus(status) && hasStatus(row['type'] as ItemType)) {
          await moveStatus(context, row['id'] as string, 'done');
        }
      }
    }
    await moveStatus(context, id, 'done');
  },
  invert: restoreStatus,
});

export const reopenTask = defineCommand({
  name: 'items.reopen',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: STATUS_TOUCHES,
  run: async (context, { id }) => {
    const { type, status } = await liveItem(context, id);
    // Open already, also when another device reopened it offline: nothing to do. A note has nothing to reopen.
    if (status !== null && !isClosedStatus(status)) return;
    assertTransition(type, status, 'todo');
    await context.update('items', id, { status: 'todo', completed_at: null });
  },
  invert: restoreStatus,
});

/** The lock of one field of an item: one row per (item, field), with the id of its natural key (§2.4, §3.4 rule 11). */
export const lockIdOf = (context: CommandContext, itemId: string, field: string): string =>
  deterministicId(context.session.tenantId, 'item_field_locks', itemId, field);

export const setPriority = defineCommand({
  name: 'items.setPriority',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    /** 1 is the most important; null unsets it. Stored as given (F4.2 Behavior 4). */
    priority: itemPrioritySchema.nullable(),
  }),
  touches: {
    items: ['priority'],
    item_field_locks: ['item_id', 'field', 'locked_at', 'unlocked_at', 'locked_by'],
  },
  run: async (context, { id, priority }) => {
    await liveItem(context, id);
    // The owner chose it, so the pipeline and the agent may only suggest another one (§3.4 rule 6, F4.2 edge cases).
    // The lock comes first: an undo runs the inverses backwards, so the old priority is set back while the lock still
    // holds, and only then is the lock taken away.
    const lockId = lockIdOf(context, id, 'priority');
    const lock = await context.lock('item_field_locks', lockId);
    if (!lock) {
      await context.insert('item_field_locks', {
        id: lockId,
        item_id: id,
        field: 'priority',
        locked_at: context.now,
        locked_by: 'user',
      });
    } else if (lock['unlocked_at'] !== null) {
      await context.update('item_field_locks', lockId, {
        locked_at: context.now,
        unlocked_at: null,
      });
    }
    await context.update('items', id, { priority });
  },
  invert: ({ entity_type, entity_id, before }: Change): Inverse | undefined => {
    if (entity_type === 'item_field_locks') return inverse(unlockField, { lock_id: entity_id });
    return before && Object.hasOwn(before, 'priority')
      ? inverse(setPriority, { id: entity_id, priority: before['priority'] ?? null })
      : undefined;
  },
});

/** A lock that exists. Locks are made by the edit commands, never by these two. */
async function existingLock(context: CommandContext, lockId: string): Promise<Row> {
  const lock = await context.lock('item_field_locks', lockId);
  if (!lock) throw new CommandError('E_NOT_FOUND', ['item_field_locks']);
  return lock;
}

const lockIdOnly = z.strictObject({
  /** `deterministicId(tenant, 'item_field_locks', item_id, field)`. */
  lock_id: idSchema,
});

/** Lets the pipeline and the agent write the field again. Undoes the lock of an edit command. */
export const unlockField = defineCommand({
  name: 'items.unlockField',
  v: 1,
  clientCallable: true,
  args: lockIdOnly,
  touches: { item_field_locks: ['unlocked_at'] },
  run: async (context, { lock_id }) => {
    const lock = await existingLock(context, lock_id);
    // Unlocked already: the first moment stays.
    if (lock['unlocked_at'] === null) {
      await context.update('item_field_locks', lock_id, { unlocked_at: context.now });
    }
  },
  invert: ({ entity_id }): Inverse => inverse(lockField, { lock_id: entity_id }),
});

/** Locks a field again. Undoes `items.unlockField`. */
export const lockField = defineCommand({
  name: 'items.lockField',
  v: 1,
  clientCallable: true,
  args: lockIdOnly,
  touches: { item_field_locks: ['locked_at', 'unlocked_at'] },
  run: async (context, { lock_id }) => {
    const lock = await existingLock(context, lock_id);
    if (lock['unlocked_at'] !== null) {
      await context.update('item_field_locks', lock_id, {
        locked_at: context.now,
        unlocked_at: null,
      });
    }
  },
  invert: ({ entity_id }): Inverse => inverse(unlockField, { lock_id: entity_id }),
});

/** An item's title, as the owner writes it: trimmed, 1 to `ITEM_TITLE_MAX` characters. */
export const itemTitleSchema = z.string().trim().min(1).max(ITEM_TITLE_MAX);
/** Markdown, with checklist lines (F4.2 Behavior 8). */
export const itemBodySchema = z.string();

/** The text columns that `items.update` changes, and that its undo gives back. */
const TEXT_COLUMNS = ['title', 'body'] as const;

/**
 * Changes the text of an item. For now the title and the body only: the undo of a split or a merge (F2.5) gives the old
 * text back with it. The other fields, and the lock of an edited field (§3.4 rule 6), come as optional fields of the
 * patch with the item screen (T4.2-17), so an app that sends this version keeps working (§3.4 rule 15).
 */
export const updateItem = defineCommand({
  name: 'items.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    patch: z
      .strictObject({ title: itemTitleSchema.optional(), body: itemBodySchema.optional() })
      .refine((patch) => Object.keys(patch).length > 0),
  }),
  touches: { items: TEXT_COLUMNS },
  run: async (context, { id, patch }) => {
    await liveItem(context, id);
    await context.update('items', id, patch);
  },
  invert: ({ entity_id, before }): Inverse | undefined => {
    const patch = Object.fromEntries(
      TEXT_COLUMNS.filter((column) => before && Object.hasOwn(before, column)).map((column) => [
        column,
        before?.[column] ?? null,
      ]),
    );
    return Object.keys(patch).length > 0
      ? inverse(updateItem, { id: entity_id, patch })
      : undefined;
  },
});

/**
 * A soft delete (F0.10 Recently deleted): the item keeps its links, so that they are there when it comes back. Deleted
 * already, also by another device offline: no change, and the first moment stays.
 */
export const deleteItem = defineCommand({
  name: 'items.delete',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { items: ['deleted_at'] },
  run: async (context, { id }) => {
    const row = await context.lock('items', id);
    if (!row) throw new CommandError('E_NOT_FOUND', ['items']);
    if (row['deleted_at'] === null) await context.update('items', id, { deleted_at: context.now });
  },
  invert: ({ entity_id }): Inverse => inverse(restoreItem, { id: entity_id }),
});

/** Brings a deleted item back, into its workspace, which must still be there. */
export const restoreItem = defineCommand({
  name: 'items.restore',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: { items: ['deleted_at'] },
  run: async (context, { id }) => {
    // A series comes back under the lineage's locks (`lockSeriesOf`), taken root first.
    await lockSeriesOf(context, [id]);
    const row = await context.lock('items', id);
    if (!row) throw new CommandError('E_NOT_FOUND', ['items']);
    const workspaceId = row['workspace_id'];
    const workspace =
      typeof workspaceId === 'string' ? await context.lock('workspaces', workspaceId) : undefined;
    if (!workspace || workspace['deleted_at'] !== null) {
      throw new CommandError('E_NOT_FOUND', ['workspace_id']);
    }
    // A series split off a series whose split was undone would repeat the days the earlier series has again (F4.3).
    const splitFrom = row['split_from_id'];
    if (typeof splitFrom === 'string') {
      const earlier = await context.lock('items', splitFrom);
      if (!earlier || earlier['deleted_at'] !== null) {
        throw new CommandError('E_RECURRENCE', ['split_undone']);
      }
    }
    await context.update('items', id, { deleted_at: null });
  },
  invert: ({ entity_id }): Inverse => inverse(deleteItem, { id: entity_id }),
});

export const ITEM_COMMANDS = [
  setStatus,
  completeTask,
  reopenTask,
  setPriority,
  unlockField,
  lockField,
  updateItem,
  deleteItem,
  restoreItem,
] as const;
