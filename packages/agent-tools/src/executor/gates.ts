// SPDX-License-Identifier: AGPL-3.0-only
// The decisions of the executor (E3 F3.2 Behavior 3), as pure functions over what the call, the turn and the data say.
// `execute.ts` gathers the facts inside the call's transaction and applies these in order; each gate has its own unit
// tests, and none of them reads the model's words as authority: the session, the channel, the taint and the allow-list
// come from the server.
import type { Change, Row } from '@dawwen/core';
import { itemFieldsOf } from '@dawwen/core';
import type { z } from 'zod';
import type { AnyTool } from '../define.js';
import type { Catalog, Risk, ToolInput } from '../schema/index.js';
import type { Escalation, ModelError } from './outcome.js';
import type { PreviewSnapshot } from './snapshot.js';

/** Where the turn runs (02 §2.9 `agent_conversations.channel`). `system`: a background run (`agent.tool_use`). */
export type AgentChannel = 'app' | 'voice' | 'whatsapp' | 'system';

/** What the server knows of the turn when the model calls a tool. Never from the model or the device. */
export interface TurnPolicy {
  channel: AgentChannel;
  /** The turn has read external content (02 §9.3.1); sticky to the end of the turn (F3.2 Behavior 5). */
  tainted: boolean;
  /**
   * The names this step may call: the native core array and the extension set, filtered for channel, background and
   * taint before every step (F3.2 Behavior 5, T3.2-09/T3.2-16). The executor checks every call against it again,
   * whatever the model was shown.
   */
  allowed: ReadonlySet<string>;
  /**
   * The owner's own typed or dictated message of this turn asks for an external action (the `external` class of the
   * pre-turn predictor, F3.2 Behavior 5a): the only way an `external` tool stays callable in a tainted turn.
   */
  externalRequested: boolean;
  /** The workspace of the conversation, or null when it spans the tenant. */
  workspaceId: string | null;
  /**
   * The owner approved this very call (the confirm route of F3.4, which checks `agent_tool_calls` first), with what its
   * held outcome showed them. It runs without asking again and is not held by the write caps, which stop a runaway
   * model, not the owner; but a run that finds a reason the preview did not show, or a row it showed that changed
   * since, is held again with a new card (a stale preview, F3.4 Behavior 2).
   * Null for a call of the model.
   */
  approval: Approval | null;
}

/**
 * What the owner saw on the confirmation card they approved: the held outcome's escalations and locked fields, and the
 * rows it showed with the fingerprint of their content (F3.4 Behavior 2), which the executor checks again before it
 * writes.
 */
export interface Approval {
  escalations: readonly Escalation[];
  lockedFields: readonly string[];
  snapshot: PreviewSnapshot;
}

/** The most the agent writes without the owner (E3 F3.1 Behavior 2, 03-ai §7.2). A write is one action group. */
export interface WriteLimits {
  perTurn: number;
  /** Over the last 24 hours, for one user: a guard against a background run or a loop across turns. */
  perDay: number;
}

export const AGENT_WRITE_LIMITS: WriteLimits = Object.freeze({ perTurn: 50, perDay: 200 });

type Gate<T> = { ok: true; value: T } | { ok: false; error: ModelError };

/**
 * The tool of a wire name (`items__complete`, F3.2 Behavior 7). A dotted name is refused like an unknown one: the
 * model only ever saw wire names, so a dotted one was made up.
 */
export function toolOfWireName(tools: Catalog<AnyTool>, wireName: string): Gate<AnyTool> {
  const tool = wireName.includes('.') ? undefined : tools.get(wireName.replaceAll('__', '.'));
  if (tool) return { ok: true, value: tool };
  return {
    ok: false,
    error: {
      code: 'unknown_tool',
      message: `There is no tool ${wireName}.`,
      hint: 'Call only the tools you were given, or tools__more to find one.',
    },
  };
}

/** The tool is callable in this step: on the allow-list, and never a command that needs the owner's presence. */
export function checkAllowed(tool: AnyTool, turn: TurnPolicy): ModelError | undefined {
  // A step-up command (§4.2) needs a fresh proof that the owner is there; a model is not.
  const stepUp = tool.kind === 'command' && tool.command.stepUp !== undefined;
  if (turn.allowed.has(tool.name) && !stepUp) return undefined;
  return {
    code: 'tool_not_allowed',
    message: `${tool.name} cannot be called now.`,
    hint: 'Use a tool of this step, or tell the owner what you would do.',
  };
}

/** The arguments, parsed by the tool's strict schema; errors name the paths, not the values. */
export function parseInput(tool: AnyTool, args: unknown): Gate<Record<string, unknown>> {
  const schema: z.ZodType<Record<string, unknown>> = tool.input as ToolInput;
  const parsed = schema.safeParse(args);
  if (parsed.success) return { ok: true, value: parsed.data };
  const fields = parsed.error.issues.flatMap((issue) => {
    const path = issue.path.map(String).join('.') || '(arguments)';
    return issue.code === 'unrecognized_keys'
      ? issue.keys.map((key) => `${path === '(arguments)' ? '' : `${path}.`}${key} (unknown field)`)
      : [`${path}: ${issue.message}`];
  });
  return {
    ok: false,
    error: {
      code: 'invalid_args',
      message: `The arguments of ${tool.name} do not match its schema.`,
      hint: 'Fix the listed fields and call it again.',
      fields: [...new Set(fields)].slice(0, 10),
    },
  };
}

/**
 * The channel and taint rules of the tier (02 §9.3.1, F3.2 Behavior 5): a background run never sends (D-033), and a
 * tainted turn sends only what the owner's own message asked for. The executor applies them to the risk of the
 * arguments, so a tool that only becomes `external` for some arguments is caught too.
 */
export function checkTier(tool: AnyTool, risk: Risk, turn: TurnPolicy): ModelError | undefined {
  if (risk !== 'external') return undefined;
  if (turn.channel !== 'system' && (!turn.tainted || turn.externalRequested)) return undefined;
  return {
    code: 'tool_not_allowed',
    message: `${tool.name} cannot be called in this conversation.`,
    hint: 'Nothing was sent. Tell the owner what you would send instead.',
  };
}

/** Why the call must wait for the owner, known before it runs (whether or not the owner approved it already). */
export function escalationsBefore(risk: Risk, turn: Pick<TurnPolicy, 'tainted'>): Escalation[] {
  if (risk === 'read') return [];
  if (risk === 'external') return ['external'];
  if (risk === 'bulk') return turn.tainted ? ['bulk', 'tainted'] : ['bulk'];
  return turn.tainted ? ['tainted'] : [];
}

/** The workspaces a change writes in: the row's, the one it left (a move), or its item's for a link row. */
export function workspacesOf(
  change: Change,
  row: Row | undefined,
  item: Row | undefined,
): string[] {
  const values = [change.before?.['workspace_id'], row?.['workspace_id'], item?.['workspace_id']];
  return [...new Set(values.filter((value): value is string => typeof value === 'string'))];
}

/** Writes in another workspace than the conversation's, or in several at once (F3.2 Behavior 4). */
export function crossesWorkspaces(touched: ReadonlySet<string>, turn: TurnPolicy): boolean {
  if (touched.size > 1) return true;
  return turn.workspaceId !== null && [...touched].some((id) => id !== turn.workspaceId);
}

/**
 * The owner-locked fields that the changes write, as `item_id:field`. `locks` are the lock rows of the touched items as
 * they are after the changes; a lock that the call itself made or reopened is taken as it was before, so a command that
 * locks what it sets (an owner's edit command) does not count as writing over a lock.
 */
export function lockedFieldsWritten(
  changes: readonly Change[],
  rows: ReadonlyMap<string, Row>,
  locks: readonly Row[],
): string[] {
  const lockChanges = new Map(
    changes
      .filter(({ entity_type }) => entity_type === 'item_field_locks')
      .map((change) => [change.entity_id, change]),
  );
  const held = new Set(
    locks
      .filter((lock) => {
        const change = lockChanges.get(text(lock['id']));
        if (!change) return lock['unlocked_at'] === null;
        if (change.before === null) return false;
        const before = Object.hasOwn(change.before, 'unlocked_at')
          ? change.before['unlocked_at']
          : lock['unlocked_at'];
        return before === null;
      })
      .map((lock) => `${text(lock['item_id'])}:${text(lock['field'])}`),
  );
  const written = changes.flatMap((change) =>
    itemFieldsOf(change, rows.get(change.entity_id)).map(
      ({ itemId, field }) => `${itemId}:${field}`,
    ),
  );
  return [...new Set(written.filter((key) => held.has(key)))];
}

/**
 * Whether the run waits for the owner: any reason at all for a call of the model; for an approved call, only a reason
 * or a locked field that the approved preview did not show.
 */
export function mustHold(
  escalations: readonly Escalation[],
  lockedFields: readonly string[],
  approval: Approval | null,
): boolean {
  if (approval === null) return escalations.length > 0 || lockedFields.length > 0;
  return (
    escalations.some((one) => !approval.escalations.includes(one)) ||
    lockedFields.some((one) => !approval.lockedFields.includes(one))
  );
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The cap the next write would break, or undefined. */
export function capReached(
  writes: { turn: number; recent: number },
  limits: WriteLimits,
): ModelError | undefined {
  const which =
    writes.turn >= limits.perTurn
      ? `${limits.perTurn} changes in this turn`
      : writes.recent >= limits.perDay
        ? `${limits.perDay} changes in a day`
        : undefined;
  if (which === undefined) return undefined;
  return {
    code: 'write_cap_reached',
    message: `Nothing was changed: the assistant may make at most ${which}.`,
    hint: 'Tell the owner what is left to do; they can do it or ask again later.',
  };
}
