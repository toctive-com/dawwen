// SPDX-License-Identifier: AGPL-3.0-only

/** Why a command did not run. Clients translate the code; it is also the outcome in `sync_commands` (§3.4). */
export const COMMAND_ERRORS = [
  'E_UNKNOWN_COMMAND',
  'E_INVALID_ARGS',
  'E_NOT_CLIENT_CALLABLE',
  'E_SERVER_OWNED',
  'E_NOT_FOUND',
  'E_ALREADY_EXISTS',
  'E_CONFLICT_NATURAL_KEY',
  /** The Personal workspace is the filing target that always exists: it is never archived (F4.1-AC1). */
  'E_WORKSPACE_PERSONAL_LOCKED',
  /**
   * The status may not go from its value to the asked one: the table of the item's status machine, or of a project's
   * statuses, does not allow it, or the type of the item has no status (F4.2 Behaviors 1 and 3, F4.2-AC2).
   */
  'E_STATUS_TRANSITION',
  /**
   * The item cannot go under that parent (F4.2 Behavior 6): the parent has no status, is the item or one of its subtasks,
   * is in another workspace, or would put the item more than `ITEM_DEPTH_MAX` levels under its top item. The second
   * field says which: `type`, `cycle`, `workspace_id` or `depth`.
   */
  'E_ITEM_PARENT',
  /**
   * A reminder relative to the due time (`relative_to_due`) on an item without a due date or time (F4.3 Behavior 4):
   * there is nothing to be before. F2.9 asks «أفكرك إمتى؟» instead (F2.3 Behavior 6).
   */
  'E_REMINDER_NO_DUE',
  /**
   * The person went into another by a merge that can still be undone (F4.4 Behavior 6): they come back with the undo of
   * the merge (`people.unmerge`), which gives back their links and names too, not with a restore from Recently deleted.
   */
  'E_PERSON_MERGED',
] as const;

export type CommandErrorCode = (typeof COMMAND_ERRORS)[number];

/** An expected refusal. Other errors are bugs or failures of the system. */
export class CommandError extends Error {
  override name = 'CommandError';

  /** `fields` are names from the code, such as `patch.locale`, never values. */
  constructor(
    readonly code: CommandErrorCode,
    readonly fields: readonly string[] = [],
  ) {
    super([code, ...fields].join(' '));
  }
}
