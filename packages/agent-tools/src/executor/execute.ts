// SPDX-License-Identifier: AGPL-3.0-only
// The executor of the agent tools (E3 F3.2 Behavior 3, 02-architecture §5.3-§5.4, T3.2-03): takes one tool call of the
// model and runs it, or refuses it, or holds it for the owner. Order:
//
//   1. the tool of the wire name, on this step's allow-list → 2. the arguments, by the tool's zod schema → 3. the risk
//   of these arguments, and the channel/taint rules of that tier → 4. in one transaction of the session's tenant: the
//   conversation's workspace; for a write, the agent's write lock, a replay check, the escalations known before running
//   (bulk, external, tainted), the write caps, then the command calls in a savepoint, checked for the escalations only
//   the changes show (an owner-locked field, another workspace) → rolled back and held for the owner, or kept as one
//   action group.
//
// The tenant and the user come from the session only: a row of another tenant is invisible under row-level security,
// so a call that names one fails as not found and writes nothing (F3.2-AC5).
//
// An approved call (F3.4, `turn.approval`) is checked against its card before it writes: the rows the card showed are
// read again, and if their content changed, or the run changes a row or finds a reason the card did not show, nothing
// is written and a new card is returned (`stale`). `confirmToolCall` (../confirmation) runs it in the transaction that
// moved the call to `approved`; `recordToolCallOutcome` persists a model call's outcome as its `agent_tool_calls` row.
//
// Not here yet: handle resolution (`I12` → uuid, T3.2-20) runs before step 2 once it lands; the unique
// `agent_tool_call_executions` row that makes concurrent confirmations exactly-once is T3.2-17. Until then a replay is
// found by the action group's `source_ref.tool_call_id`, under a per-user advisory lock, and must have the same
// `tool_name` and `args_hash`.
//
// Known limit until the runner looks a call up by its `agent_tool_calls` row before running it (T3.1-17): only a call
// that changed something leaves a trace here (its group). A call that changed nothing, failed, or was held runs again
// when its position is retried: completing a done item changes nothing, and if the owner reopens it before the retry,
// the retry completes it again. An empty action group would be an undo step that undoes nothing in the owner's activity
// log, so no marker is written.
import {
  CommandError,
  type Change,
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
import type { AnyTool, CommandTool } from '../define.js';
import type { Catalog, PreviewContext, PreviewLocale, Risk } from '../schema/index.js';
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
import { argsHashOf, type CallPosition, idempotencyKeyOf, toolCallIdOf } from './keys.js';
import { entityRefsOf, snapshotOf } from './snapshot.js';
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
}

type Input = Record<string, Json>;
type Identity = Pick<ToolCallOutcome, 'toolName' | 'idempotencyKey' | 'toolCallId'>;

/** Runs, refuses or holds one tool call. Throws only for failures of the system, never for the model's mistakes. */
export async function executeToolCall(
  call: ToolCallRequest,
  turn: TurnContext,
  deps: ExecutorDependencies,
): Promise<ToolCallOutcome> {
  const prepared = prepare(call, turn, deps);
  if (!prepared.ok) return prepared.outcome;
  return deps.db.withTenant(turn.session, (tx) => runPrepared(tx, prepared.call, turn, deps));
}

/**
 * The same, in a transaction of the session's tenant that the caller holds. The confirm path (F3.4) runs an approved
 * call in the transaction that moved it to `approved`, so the decision and the run commit together or not at all.
 */
export async function executeToolCallIn(
  tx: Transaction,
  call: ToolCallRequest,
  turn: TurnContext,
  deps: ExecutorDependencies,
): Promise<ToolCallOutcome> {
  const prepared = prepare(call, turn, deps);
  if (!prepared.ok) return prepared.outcome;
  return runPrepared(tx, prepared.call, turn, deps);
}

interface PreparedCall {
  tool: AnyTool;
  input: Input;
  risk: Risk;
  id: Identity;
  toolCallId: string;
  conversationId: string;
}

/** The checks that need no data: the tool, the allow-list, the arguments, and the tier rules of their risk. */
function prepare(
  call: ToolCallRequest,
  turn: TurnContext,
  deps: ExecutorDependencies,
): { ok: true; call: PreparedCall } | { ok: false; outcome: ToolCallOutcome } {
  const idempotencyKey = idempotencyKeyOf(call);
  const toolCallId = toolCallIdOf(turn.session.tenantId, idempotencyKey);
  const identity = (toolName: string | null): Identity => ({
    toolName,
    idempotencyKey,
    toolCallId,
  });
  const reject = (toolName: string | null, error: ModelError) =>
    ({ ok: false, outcome: { ...identity(toolName), status: 'rejected', error } }) as const;

  const found = toolOfWireName(deps.tools, call.name);
  if (!found.ok) return reject(null, found.error);
  const tool = found.value;
  const refused = checkAllowed(tool, turn);
  if (refused) return reject(tool.name, refused);
  const parsed = parseInput(tool, call.args);
  if (!parsed.ok) return reject(tool.name, parsed.error);
  const input = parsed.value as Input;
  const risk = riskOf(tool, input, { workspaceId: turn.workspaceId });
  const tierRefused = checkTier(tool, risk, turn);
  if (tierRefused) return reject(tool.name, tierRefused);
  return {
    ok: true,
    call: {
      tool,
      input,
      risk,
      id: identity(tool.name),
      toolCallId,
      conversationId: call.conversationId,
    },
  };
}

async function runPrepared(
  tx: Transaction,
  { tool, input, risk, id, toolCallId, conversationId }: PreparedCall,
  turn: TurnContext,
  deps: ExecutorDependencies,
): Promise<ToolCallOutcome> {
  const repo = createRepo(tx, turn.session.tenantId, agentActor(turn), turn.session.userId);
  if (turn.workspaceId !== null) {
    const workspace = await repo.get('workspaces', turn.workspaceId);
    if (!workspace || workspace['deleted_at'] !== null) {
      return { ...id, status: 'rejected', error: notFound(['workspaces']) };
    }
  }
  if (tool.kind === 'query') {
    const now = deps.now().toISOString();
    const rows: unknown = await tool.query(
      {
        workspaceId: turn.workspaceId,
        session: turn.session,
        now,
        get: (table, rowId) => repo.get(table, rowId),
        find: (table, where) => repo.find(table, where),
      },
      input,
    );
    return {
      ...id,
      status: 'executed',
      risk,
      input,
      result: tool.project(rows, input),
      actionGroupId: undefined,
      replayed: false,
    };
  }
  const write = { tool, input, risk, id, toolCallId, conversationId };
  return runWrite(tx, write, turn, deps);
}

interface WriteCall {
  tool: CommandTool;
  input: Input;
  risk: Risk;
  id: Identity;
  toolCallId: string;
  conversationId: string;
}

/** Thrown inside the savepoint to roll the changes back when they show a reason to ask the owner. */
class HoldForOwner extends Error {
  constructor(
    readonly escalations: readonly Escalation[],
    readonly lockedFields: readonly string[],
    /** What the run would have changed: the rows the card shows. */
    readonly changes: readonly Change[],
  ) {
    super('held for the owner');
  }
}

async function runWrite(
  tx: Transaction,
  { tool, input, risk, id, toolCallId, conversationId }: WriteCall,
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
      result: tool.project({ changes: previous.changes }, input),
      actionGroupId: previous.groupId,
      replayed: true,
    };
  }

  const preview = {
    ar: tool.describe(input, deps.preview('ar')),
    en: tool.describe(input, deps.preview('en')),
  };
  const { approval } = turn;
  const repo = createRepo(tx, session.tenantId, agentActor(turn), session.userId);
  const read = (table: string, rowId: string) => repo.get(table, rowId);
  const hold = async ({ escalations, lockedFields, changes }: HoldForOwner) =>
    ({
      ...id,
      status: 'awaiting_confirmation',
      risk: escalations.includes('cross_workspace') && risk === 'write' ? 'bulk' : risk,
      escalations,
      input,
      lockedFields,
      preview,
      // Read after the savepoint rolled back: the rows as they are now, which is what the card shows.
      snapshot: await snapshotOf(entityRefsOf(changes), read),
      stale: approval !== null,
    }) as const;
  // The rows the owner saw on the card, read again before anything runs (F3.4 Behavior 2, AC2).
  // Locked, as the commands lock them: an owner's change that commits after this check would otherwise be written over
  // by the run below. A change that committed before it is seen here; one that comes later waits for this transaction.
  const readLocked = (table: string, rowId: string) => repo.get(table, rowId, { lock: true });
  const changedSince =
    approval !== null &&
    (await snapshotOf(approval.snapshot.entityRefs, readLocked)).fingerprint !==
      approval.snapshot.fingerprint;
  const known = escalationsBefore(risk, turn);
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

  const calls = tool
    .args(input, {
      workspaceId: turn.workspaceId,
      session,
      now: now.toISOString(),
      newId: deps.newId,
    })
    .map((args: unknown) => ({ command: tool.command, args }));
  // The commands always run in a savepoint, also for a call held before running (a dry run, always rolled back): the
  // changes show what the preview must tell the owner (locked fields, other workspaces), and an approved call is
  // checked again against what its preview showed.
  try {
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
      // An approved run that changes a row the card did not show is not what the owner approved either.
      const unseen =
        approval !== null &&
        entityRefsOf(done.changes).some((ref) => !approval.snapshot.entityRefs.includes(ref));
      if (mustHold(escalations, found.lockedFields, approval) || changedSince || unseen) {
        throw new HoldForOwner(escalations, found.lockedFields, done.changes);
      }
      return done;
    });
    return {
      ...id,
      status: 'executed',
      risk,
      input,
      result: tool.project({ changes: run.changes }, input),
      actionGroupId: run.groupId,
      replayed: false,
    };
  } catch (error) {
    if (error instanceof HoldForOwner) return hold(error);
    const refusal = refusalOf(error);
    if (refusal) return { ...id, status: 'failed', error: refusal };
    throw error;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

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
