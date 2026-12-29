// SPDX-License-Identifier: AGPL-3.0-only
// The status and priority commands of items (E4 F4.2 Behaviors 3 and 4, T4.2-02). All run offline (§3.4.1, "Items":
// complete, reopen, update). The same commands serve the status chip, the header checkbox and the agent's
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
import { deterministicId } from '../ids.js';
import { instantSchema } from '../instant.js';
import { assertTransition, isClosedStatus } from './status-machine.js';

const idOnly = z.strictObject({ id: z.uuid() });

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** A live item, locked for the rest of the command. A deleted one is gone for commands (F4.2 edge cases). */
async function liveItem(
  context: CommandContext,
  id: string,
): Promise<{ type: ItemType; status: ItemStatus | null }> {
  const row = await context.lock('items', id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['items']);
  return { type: row['type'] as ItemType, status: row['status'] as ItemStatus | null };
}

/**
 * Moves an item to `to` when the status machine allows it. Entering `done` sets `completed_at`: the moment of the run,
 * so the server's own on apply (§3.4), unless the undo of a reopen brings back the first one. Leaving it clears it.
 */
async function moveStatus(
  context: CommandContext<{ items: readonly ['status', 'completed_at'] }>,
  id: string,
  to: ItemStatus,
  completedAt?: string,
): Promise<void> {
  const { type, status } = await liveItem(context, id);
  // Staying is no change, also for a second device that did the same offline: the first moment stays.
  if (status === to) return;
  assertTransition(type, status, to);
  await context.update('items', id, {
    status: to,
    completed_at: to === 'done' ? (completedAt ?? context.now) : null,
  });
}

/** The command that puts back the status (and the completion moment) of `before`. */
function restoreStatus({ entity_type, entity_id, before }: Change): Inverse | undefined {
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

const STATUS_TOUCHES = { items: ['status', 'completed_at'] } as const;

export const setStatus = defineCommand({
  name: 'items.setStatus',
  v: 1,
  clientCallable: true,
  args: z
    .strictObject({
      id: z.uuid(),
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
  args: idOnly,
  touches: STATUS_TOUCHES,
  run: (context, { id }) => moveStatus(context, id, 'done'),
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
const lockIdOf = (context: CommandContext, itemId: string, field: string): string =>
  deterministicId(context.session.tenantId, 'item_field_locks', itemId, field);

export const setPriority = defineCommand({
  name: 'items.setPriority',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: z.uuid(),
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
  lock_id: z.uuid(),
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

export const ITEM_COMMANDS = [
  setStatus,
  completeTask,
  reopenTask,
  setPriority,
  unlockField,
  lockField,
] as const;
