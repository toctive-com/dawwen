// SPDX-License-Identifier: AGPL-3.0-only
// What the executor answers: an outcome for the runner, which persists it (`agent_tool_calls`, F3.1/F3.4), and the
// JSON the model reads as the tool result. The model's text never carries ids of rows, values of the owner's data or
// stack traces: codes, field paths and one English hint, so a model can correct itself and nothing leaks.
import type { ClientAction, Json } from '@dawwen/core';
import type { Risk } from '../schema/index.js';

export const MODEL_ERROR_CODES = Object.freeze([
  /** No tool of that wire name, or a dotted name instead of the wire name. */
  'unknown_tool',
  /** The tool exists but this step may not call it: not in the allow-list, channel or taint (F3.2 Behavior 5). */
  'tool_not_allowed',
  /** The arguments do not match the tool's schema. */
  'invalid_args',
  /** A handle of the arguments was never given in this conversation, or names another kind (Behavior 3a). */
  'unknown_handle',
  /** A row the call names does not exist for this owner (another tenant's row is not found either, F3.2-AC5). */
  'not_found',
  /** The command refused the change on the current state (a status the item cannot go to…). */
  'refused',
  /**
   * The call's position (conversation, message, index) ran already with another tool or other arguments: nothing runs,
   * and the stored result of that other call is not given as this one's.
   */
  'idempotency_conflict',
  /** The agent wrote as much as it may in this turn or this day (E3 F3.1 Behavior 2, 03-ai §7.2). */
  'write_cap_reached',
] as const);

export type ModelErrorCode = (typeof MODEL_ERROR_CODES)[number];

export interface ModelError {
  code: ModelErrorCode;
  /** One English sentence for the model. */
  message: string;
  /** What to do instead. */
  hint?: string;
  /** Paths of the arguments at fault, or the names of a command's refusal; never values. */
  fields?: readonly string[];
}

/** Why a call waits for the owner instead of running (02 §5.3, §9.3.1; E3 F3.2 Behaviors 2-5). */
export const ESCALATIONS = Object.freeze([
  /** The tool's risk for these arguments is `bulk` (more than `BULK_THRESHOLD` items, a delete…). */
  'bulk',
  /** An `external` action: always confirmed (D-033). */
  'external',
  /** A write in a tainted turn (02 §9.3.1). */
  'tainted',
  /** The call writes a field the owner locked by hand (02 §3.4 rule 6). */
  'locked_field',
  /** The call writes in another workspace than the conversation's, or in several (F3.2 Behavior 4). */
  'cross_workspace',
  /** The call makes a new person: always one tap, create or merge (D-050), even when the owner asked for it. */
  'new_person',
] as const);

export type Escalation = (typeof ESCALATIONS)[number];

interface Identified {
  /** The dotted name, or null when the model named no tool of the catalog. */
  toolName: string | null;
  idempotencyKey: string;
  toolCallId: string;
}

/**
 * What happened to one call. `rejected`: the executor refused before running anything. `failed`: a command refused it
 * and its changes were rolled back. `awaiting_confirmation`: nothing ran; the owner decides (F3.4). `executed`: it ran
 * in one action group (or changed nothing, with no group), or it had run already (`replayed`).
 */
export type ToolCallOutcome = Identified &
  (
    | { status: 'rejected' | 'failed'; error: ModelError }
    | {
        status: 'awaiting_confirmation';
        risk: Risk;
        escalations: readonly Escalation[];
        /** The validated arguments, for the confirmation card and the approved run. */
        input: Json;
        /** The owner-locked fields the call would write, as `item_id:field`. */
        lockedFields: readonly string[];
        preview: { ar: string; en: string };
        /**
         * What the card shows besides the preview, from the tool's `confirm.card` (the similar people of a new person,
         * D-050), read when the call was held. For the owner, not the model: ids are ids. Null: the tool has none.
         */
        card: Json | null;
      }
    | {
        status: 'executed';
        risk: Risk;
        input: Json;
        result: Json;
        actionGroupId: string | undefined;
        replayed: boolean;
        /**
         * The directive the device applies (`set_scope` of `workspaces.switch`), with real ids; the runner sends it to
         * the client and keeps the conversation's workspace in step. Null for every write and most reads.
         */
        clientAction: ClientAction | null;
        /** What the screens show besides the text (chips of a question), with real ids. Null: nothing. */
        ui: Json | null;
      }
  );

const AWAITING =
  'Not run yet: the owner must confirm it first. Tell them what you propose and stop; do not call it again.';

/** The tool result the model reads. */
export function modelResultOf(outcome: ToolCallOutcome): Json {
  switch (outcome.status) {
    case 'executed':
      return { ok: true, result: outcome.result };
    case 'awaiting_confirmation':
      return { ok: true, status: 'awaiting_confirmation', message: AWAITING };
    case 'rejected':
    case 'failed': {
      const { code, message, hint, fields } = outcome.error;
      return {
        ok: false,
        error: {
          code,
          message,
          ...(hint === undefined ? {} : { hint }),
          ...(fields === undefined ? {} : { fields: [...fields] }),
        },
      };
    }
  }
}
