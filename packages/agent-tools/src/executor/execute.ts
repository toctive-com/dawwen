// SPDX-License-Identifier: AGPL-3.0-only
// The executor of the agent tools (E3 F3.2 Behavior 3, 02-architecture §5.3-§5.4, T3.2-03): takes one tool call of the
// model and runs it, or refuses it, or holds it for the owner. Order:
//
//   1. the tool of the wire name, on this step's allow-list → 2. the arguments, by the tool's zod schema, their handles
//   resolved to ids by the conversation's map (Behavior 3a) → 3. the risk
//   of these arguments, and the channel/taint rules of that tier → 4. in one transaction of the session's tenant: the
//   conversation's workspace; for a write, the agent's write lock, a replay check, the escalations known before running
//   (bulk, external, tainted), the write caps, then the command calls in a savepoint, checked for the escalations only
//   the changes show (an owner-locked field, another workspace) → rolled back and held for the owner, or kept as one
//   action group.
//
// The tenant and the user come from the session only: a row of another tenant is invisible under row-level security,
// so a call that names one fails as not found and writes nothing (F3.2-AC5).
//
// The projection the model reads names entities by handles, issued by the same map (`withHandles`): `agent_handles` of
// the conversation (T3.2-20), in the call's transaction. A call whose entity arguments are no handles (`malformed_id`)
// or handles never issued (`hallucinated_ref`) is refused with a hint and counted on the F0.8 dashboard
// (`dawwen.agent.entity_args`, through `countEntityArgs`); a write that names a handle first shown in a tainted result asks the owner. The outcome
// carries the entities behind the handles of the arguments and of the result, for the `ui` of the SSE tool events.
//
// Not here yet: the `agent_tool_calls` row
// and the stored result are the runner's (T3.1-17, T3.4-02), which persists this outcome; the unique
// `agent_tool_call_executions` row that makes concurrent confirmations exactly-once is T3.2-17. Until then a replay is
// found by the action group's `source_ref.tool_call_id`, under a per-user advisory lock, and must have the same
// `tool_name` and `args_hash`.
//
// Known limit until `agent_tool_calls` exists (T3.1-17, T3.2-17): only a call that changed something leaves a trace (its
// group). A call that changed nothing, failed, or was held runs again when its position is retried: completing a done
// item changes nothing, and if the owner reopens it before the retry, the retry completes it again. An empty action
// group would be an undo step that undoes nothing in the owner's activity log, so no marker is written; the
// `agent_tool_calls` row of the runner, with its stored result, closes the gap.
import {
  CommandError,
  type Change,
  type HandleEntity,
  type HandleRejection,
  type Json,
  type Row,
  type Session,
  type CommandErrorCode,
} from '@dawwen/core';
import {
  agentCallGroup,
  countAgentWrites,
  createRepo,
  type Database,
  DatabaseError,
  itemLocksOf,
  type JobQueue,
  lockAgentWrites,
  runCommands,
  type Transaction,
} from '@dawwen/db';
import { type AnyTool, type CommandTool, commandCallsOf, type QueryContext } from '../define.js';
import type { Catalog, PreviewContext, PreviewLocale, Risk, ToolInput } from '../schema/index.js';
import { riskOf } from '../schema/index.js';
import {
  AGENT_WRITE_LIMITS,
  capReached,
  checkAllowed,
  checkTier,
  crossesWorkspaces,
  escalationsBefore,
  lockedFieldsWritten,
  mustHold,
  parseInput,
  toolOfWireName,
  type TurnPolicy,
  workspacesOf,
  type WriteLimits,
} from './gates.js';
import {
  agentHandleMap,
  type HandleMap,
  malformedHandleError,
  malformedHandlePaths,
  resolveHandles,
  withHandles,
} from './handles.js';
import { argsHashOf, type CallPosition, idempotencyKeyOf, toolCallIdOf } from './keys.js';
import type { Escalation, ModelError, ToolCallOutcome } from './outcome.js';

/** One tool call as the model made it. */
export interface ToolCallRequest extends CallPosition {
  /** The wire name (`items__complete`). */
  name: string;
  /** The arguments, parsed from the model's JSON. */
  args: unknown;
}

/** The turn the call belongs to, from the server's state of it. */
export interface TurnContext extends TurnPolicy {
  /** The signed-in owner: the only source of the tenant and the user. */
  session: Session;
  turnId: string;
  /**
   * The handles of the conversation: resolves those of the arguments, issues those of the result (Behavior 3a). The
   * server leaves it out and gets `agent_handles` of the call's conversation; tests may hold them in memory.
   */
  handles?: HandleMap | undefined;
}

export interface ExecutorDependencies {
  db: Database;
  tools: Catalog<AnyTool>;
  now: () => Date;
  /** New UUIDv7 ids, for the rows the commands create and for the history. */
  newId: () => string;
  /** The translator of each language, for the ar/en summary of the action group and the confirmation preview. */
  preview: (locale: PreviewLocale) => PreviewContext;
  jobs?: JobQueue | undefined;
  limits?: WriteLimits | undefined;
  /**
   * Counts each call with entity arguments by how its handles fared (F0.8 dashboard, Behavior 3a): the API passes
   * `measure.agentEntityArgs` of `@dawwen/observability`, which this package may not import (02 §1 rule 4).
   */
  countEntityArgs?: ((code: HandleRejection | 'resolved') => void) | undefined;
}

type Input = Record<string, Json>;
type Identity = Pick<ToolCallOutcome, 'toolName' | 'idempotencyKey' | 'toolCallId'>;

/** The handles of one call (Behavior 3a): what the SSE events show as `ui`, and what the dashboard counts. */
export interface HandleTrace {
  /** The entities the arguments name. */
  args: readonly HandleEntity[];
  /** The entities behind the handles of the result the model read. */
  result: readonly HandleEntity[];
  /** Why an entity argument was refused, or null. */
  rejection: HandleRejection | null;
  /** The call has entity arguments: the denominator of the malformed-id rate. */
  idBearing: boolean;
}

/** An outcome of the executor, with the handles of the call. */
export type ExecutedToolCall = ToolCallOutcome & { handles: HandleTrace };

/** Runs, refuses or holds one tool call. Throws only for failures of the system, never for the model's mistakes. */
export async function executeToolCall(
  call: ToolCallRequest,
  turn: TurnContext,
  deps: ExecutorDependencies,
): Promise<ExecutedToolCall> {
  const trace: HandleTrace = { args: [], result: [], rejection: null, idBearing: false };
  const handles =
    turn.handles ??
    agentHandleMap({
      tenantId: turn.session.tenantId,
      conversationId: call.conversationId,
      turnId: turn.turnId,
    });
  const outcome = await runCall(call, turn, deps, handles, trace);
  if (trace.idBearing) deps.countEntityArgs?.(trace.rejection ?? 'resolved');
  return { ...outcome, handles: trace };
}

async function runCall(
  call: ToolCallRequest,
  turn: TurnContext,
  deps: ExecutorDependencies,
  handles: HandleMap,
  trace: HandleTrace,
): Promise<ToolCallOutcome> {
  const idempotencyKey = idempotencyKeyOf(call);
  const toolCallId = toolCallIdOf(turn.session.tenantId, idempotencyKey);
  const identity = (toolName: string | null): Identity => ({
    toolName,
    idempotencyKey,
    toolCallId,
  });

  const found = toolOfWireName(deps.tools, call.name);
  if (!found.ok) return { ...identity(null), status: 'rejected', error: found.error };
  const tool = found.value;
  const id = identity(tool.name);
  const refused = checkAllowed(tool, turn);
  if (refused) return { ...id, status: 'rejected', error: refused };
  const parsed = parseInput(tool, call.args);
  if (!parsed.ok) {
    const malformed = malformedHandlePaths(tool.input as ToolInput, parsed.issues);
    if (malformed.length === 0) return { ...id, status: 'rejected', error: parsed.error };
    trace.idBearing = true;
    trace.rejection = 'malformed_id';
    // Only entity arguments at fault: the model needs the handle hint; with others, every field is listed.
    const error =
      malformed.length === parsed.issues.length
        ? malformedHandleError('unknown_handle', malformed)
        : malformedHandleError('invalid_args', parsed.error.fields ?? malformed);
    return { ...id, status: 'rejected', error };
  }

  return deps.db.withTenant(turn.session, async (tx) => {
    const resolved = await resolveHandles(tool.input as ToolInput, parsed.value, handles, tx);
    if (!resolved.ok) {
      trace.idBearing = true;
      trace.rejection = resolved.rejection;
      return { ...id, status: 'rejected', error: resolved.error };
    }
    trace.idBearing = resolved.entities.length > 0;
    trace.args = resolved.entities;
    const input = resolved.value as Input;
    const risk = riskOf(tool, input, { workspaceId: turn.workspaceId });
    const tierRefused = checkTier(tool, risk, turn);
    if (tierRefused) return { ...id, status: 'rejected', error: tierRefused };
    // The result shows what the call read or wrote; in a tainted turn its new handles are tainted (02 §9.3.1). Per-result
    // taint (T3.2-16) narrows this to the results that project external content.
    const shown = async (projection: Json) => {
      const { value, entities } = await withHandles(projection, handles, tx, {
        tainted: turn.tainted,
      });
      trace.result = entities;
      return value;
    };

    const repo = createRepo(tx, turn.session.tenantId, agentActor(turn), turn.session.userId);
    if (turn.workspaceId !== null) {
      const workspace = await repo.get('workspaces', turn.workspaceId);
      if (!workspace || workspace['deleted_at'] !== null) {
        return { ...id, status: 'rejected', error: notFound(['workspaces']) };
      }
    }
    if (tool.kind === 'query') {
      const rows: unknown = await tool.query(queryContext(tx, turn, deps), input);
      return {
        ...id,
        status: 'executed',
        risk,
        input,
        result: await shown(tool.project(rows, input)),
        actionGroupId: undefined,
        replayed: false,
      };
    }
    const write = {
      tool,
      input,
      risk,
      id,
      toolCallId,
      conversationId: call.conversationId,
      // A handle first shown in external content is never a write target without the owner (Behavior 3a "Taint").
      taintedTarget: resolved.tainted,
      shown,
    };
    return runWrite(tx, write, turn, deps);
  });
}

interface WriteCall {
  tool: CommandTool;
  input: Input;
  risk: Risk;
  id: Identity;
  toolCallId: string;
  conversationId: string;
  taintedTarget: boolean;
  /** The projection as the model reads it, with handles. */
  shown: (projection: Json) => Promise<Json>;
}

/** Thrown inside the savepoint to roll the changes back when they show a reason to ask the owner. */
class HoldForOwner extends Error {
  constructor(
    readonly escalations: readonly Escalation[],
    readonly lockedFields: readonly string[],
  ) {
    super('held for the owner');
  }
}

async function runWrite(
  tx: Transaction,
  { tool, input, risk, id, toolCallId, conversationId, taintedTarget, shown }: WriteCall,
  turn: TurnContext,
  deps: ExecutorDependencies,
): Promise<ToolCallOutcome> {
  const { session } = turn;
  // Every agent write of this user waits here for the one before to commit, so the replay check and the caps below
  // stay true until this transaction ends.
  await lockAgentWrites(tx, session.tenantId, session.userId);

  const argsHash = argsHashOf(tool.name, input);
  const previous = await agentCallGroup(tx, { userId: session.userId, toolCallId });
  if (previous) {
    const { tool_name: ranTool, args_hash: ranArgs } = previous.sourceRef;
    if (ranTool !== tool.name || ranArgs !== argsHash) {
      return {
        ...id,
        status: 'rejected',
        error: {
          code: 'idempotency_conflict',
          message: 'This call position already ran with another tool or other arguments.',
          hint: 'Nothing was run. Read the current state and make a new call.',
        },
      };
    }
    return {
      ...id,
      status: 'executed',
      risk,
      input,
      result: await shown(tool.project({ changes: previous.changes }, input)),
      actionGroupId: previous.groupId,
      replayed: true,
    };
  }

  const preview = {
    ar: tool.describe(input, deps.preview('ar')),
    en: tool.describe(input, deps.preview('en')),
  };
  // Read after the dry run was rolled back, so the card shows the data as it is.
  const hold = async (
    escalations: readonly Escalation[],
    lockedFields: readonly string[],
  ): Promise<ToolCallOutcome> => ({
    ...id,
    status: 'awaiting_confirmation',
    risk: escalations.includes('cross_workspace') && risk === 'write' ? 'bulk' : risk,
    escalations,
    input,
    lockedFields,
    preview,
    card: tool.card ? await tool.card(queryContext(tx, turn, deps), input) : null,
  });

  const { approval } = turn;
  const known = [
    ...escalationsBefore(risk, { tainted: turn.tainted || taintedTarget }),
    ...(tool.confirm ? [tool.confirm.escalation] : []),
  ];
  const now = deps.now();
  // A call that will be held is not stopped by the caps: the owner decides it, and an approved call is the owner's.
  if (approval === null && known.length === 0) {
    const limits = deps.limits ?? AGENT_WRITE_LIMITS;
    const writes = await countAgentWrites(tx, {
      userId: session.userId,
      turnId: turn.turnId,
      since: new Date(now.getTime() - DAY_MS),
    });
    const cap = capReached(writes, limits);
    if (cap) return { ...id, status: 'rejected', error: cap };
  }

  // The commands always run in a savepoint, also for a call held before running (a dry run, always rolled back): the
  // changes show what the preview must tell the owner (locked fields, other workspaces), and an approved call is
  // checked again against what its preview showed.
  try {
    // Read before the savepoint: a tag of that name, the end of a list. A refusal here (no such tag) is the model's.
    const calls = await commandCallsOf(tool, input, {
      ...queryContext(tx, turn, deps),
      now: now.toISOString(),
      newId: deps.newId,
    });
    const run = await tx.transaction(async (savepoint) => {
      const done = await runCommands(savepoint, calls, {
        session,
        origin: {
          source: 'agent',
          actor: agentActor(turn),
          ref: {
            tool_call_id: toolCallId,
            turn_id: turn.turnId,
            conversation_id: conversationId,
            tool_name: tool.name,
            args_hash: argsHash,
          },
          summary: preview,
        },
        now,
        newId: deps.newId,
        jobs: deps.jobs,
      });
      const found = await escalationsAfter(savepoint, done.changes, turn);
      // A card held again shows what the owner approved as well as what is new.
      const escalations = [
        ...new Set([...known, ...(approval?.escalations ?? []), ...found.escalations]),
      ];
      if (mustHold(escalations, found.lockedFields, approval)) {
        throw new HoldForOwner(escalations, found.lockedFields);
      }
      return done;
    });
    return {
      ...id,
      status: 'executed',
      risk,
      input,
      result: await shown(tool.project({ changes: run.changes }, input)),
      actionGroupId: run.groupId,
      replayed: false,
    };
  } catch (error) {
    if (error instanceof HoldForOwner) return await hold(error.escalations, error.lockedFields);
    const refusal = refusalOf(error);
    if (refusal) return { ...id, status: 'failed', error: refusal };
    throw error;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a read query, and the card of a held call, may read: the rows of the tenant, nothing written. */
function queryContext(
  tx: Transaction,
  turn: TurnContext,
  deps: ExecutorDependencies,
): QueryContext {
  const repo = createRepo(tx, turn.session.tenantId, agentActor(turn), turn.session.userId);
  return {
    workspaceId: turn.workspaceId,
    session: turn.session,
    now: deps.now().toISOString(),
    get: (table, rowId) => repo.get(table, rowId),
    find: (table, where) => repo.find(table, where),
  };
}

/** The agent acting for the owner of the session (§3.4 rule 13: from the server, never from the call). */
const agentActor = (turn: TurnContext) => ({
  kind: 'agent' as const,
  user_id: turn.session.userId,
  ref: { turn_id: turn.turnId },
});

/** The escalations that only the changes show: owner-locked fields and other workspaces. */
async function escalationsAfter(
  tx: Transaction,
  changes: readonly Change[],
  turn: TurnContext,
): Promise<{ escalations: Escalation[]; lockedFields: string[] }> {
  const repo = createRepo(tx, turn.session.tenantId, agentActor(turn), turn.session.userId);
  const rows = new Map<string, Row>();
  const rowOf = async (table: string, rowId: string) => {
    const key = `${table}:${rowId}`;
    if (!rows.has(key)) rows.set(key, (await repo.get(table, rowId)) ?? {});
    return rows.get(key);
  };
  const touched = new Set<string>();
  const byEntity = new Map<string, Row>();
  const itemIds = new Set<string>();
  for (const change of changes) {
    const row = await rowOf(change.entity_type, change.entity_id);
    if (row) byEntity.set(change.entity_id, row);
    const itemId = change.entity_type === 'items' ? change.entity_id : row?.['item_id'];
    if (typeof itemId === 'string') itemIds.add(itemId);
    const item =
      typeof row?.['item_id'] === 'string' ? await rowOf('items', row['item_id']) : undefined;
    for (const workspace of workspacesOf(change, row, item)) touched.add(workspace);
  }
  const lockedFields = lockedFieldsWritten(changes, byEntity, await itemLocksOf(tx, [...itemIds]));
  const escalations: Escalation[] = [];
  if (lockedFields.length > 0) escalations.push('locked_field');
  if (crossesWorkspaces(touched, turn)) escalations.push('cross_workspace');
  return { escalations, lockedFields };
}

const notFound = (fields: readonly string[]): ModelError => ({
  code: 'not_found',
  message: 'Something the call names does not exist.',
  hint: 'Look it up again with a read tool and use what it returns.',
  fields,
});

const NOT_FOUND_CODES: readonly CommandErrorCode[] = ['E_NOT_FOUND'];
/** Foreign key: the row named does not exist for this tenant, even if it does for another. */
const FOREIGN_KEY_VIOLATION = '23503';

/** The model's view of an expected refusal, or undefined for a failure of the system. */
function refusalOf(error: unknown): ModelError | undefined {
  if (error instanceof CommandError) {
    if (NOT_FOUND_CODES.includes(error.code)) return notFound(error.fields);
    return {
      code: 'refused',
      message: `The change was refused (${error.code}).`,
      hint: 'Nothing was changed. Read the current state, then try something that fits it.',
      fields: [error.code, ...error.fields],
    };
  }
  if (error instanceof DatabaseError && error.code === FOREIGN_KEY_VIOLATION) return notFound([]);
  return undefined;
}
