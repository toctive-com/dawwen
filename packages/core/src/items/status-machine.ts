// SPDX-License-Identifier: AGPL-3.0-only
// The lifecycle of a task or a follow-up (E4 F4.2 Behavior 3, T4.2-02). The other types have no status: the database
// keeps that (`items_status_check`), and every status command refuses them.
import { CommandError } from '../commands/errors.js';
import type { ItemStatus, ItemType } from '../enums.js';
import { hasStatus } from '../items.js';

/** Finished: `done` has a `completed_at`, `cancelled` has none. Reopening one leads back to `todo`. */
export const CLOSED_ITEM_STATUSES = ['done', 'cancelled'] as const satisfies readonly ItemStatus[];

export const isClosedStatus = (status: ItemStatus): boolean =>
  (CLOSED_ITEM_STATUSES as readonly ItemStatus[]).includes(status);

/**
 * Where each status may go. Any open state goes to every other one, `someday` included; a closed one is only reopened,
 * never closed the other way (reopen first). Every allowed step can be taken back by its reverse, so the undo of a status
 * change (§5.4) never meets a refusal of this table.
 */
export const STATUS_TRANSITIONS: Readonly<Record<ItemStatus, readonly ItemStatus[]>> = {
  inbox: ['todo', 'in_progress', 'waiting', 'someday', 'done', 'cancelled'],
  todo: ['inbox', 'in_progress', 'waiting', 'someday', 'done', 'cancelled'],
  in_progress: ['inbox', 'todo', 'waiting', 'someday', 'done', 'cancelled'],
  waiting: ['inbox', 'todo', 'in_progress', 'someday', 'done', 'cancelled'],
  someday: ['inbox', 'todo', 'in_progress', 'waiting', 'done', 'cancelled'],
  done: ['inbox', 'todo', 'in_progress', 'waiting', 'someday'],
  cancelled: ['inbox', 'todo', 'in_progress', 'waiting', 'someday'],
};

/** Whether an item of this type may go from `from` to `to`. Staying is no transition. */
export function canTransition(type: ItemType, from: ItemStatus | null, to: ItemStatus): boolean {
  if (!hasStatus(type) || from === null) return false;
  return STATUS_TRANSITIONS[from].includes(to);
}

/** Refuses a step that the table does not allow, before anything is written (F4.2-AC2). */
export function assertTransition(type: ItemType, from: ItemStatus | null, to: ItemStatus): void {
  if (!canTransition(type, from, to)) throw new CommandError('E_STATUS_TRANSITION', ['status']);
}
