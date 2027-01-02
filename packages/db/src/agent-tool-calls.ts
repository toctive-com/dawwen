// SPDX-License-Identifier: AGPL-3.0-only
// The confirmation state of agent tool calls in Postgres (E3 F3.4 Behavior 2, 02-architecture §2.9, T3.4-02). A call
// moves only here, under its row lock and by core's `transitionToolCall`; the trigger of migration 0042 holds the same
// moves whoever writes. Every function runs inside `withTenant()`, so row-level security keeps it to one tenant.
//
// Concurrency: a decision locks the row (`lockToolCall`) and decides on what it reads under the lock, so two approvals
// of the same call serialize and the second sees it decided. The expiry job skips rows that a decision holds
// (`SKIP LOCKED`) and re-checks the status when it takes a row, so an approve and the expiry never both win.
import {
  SYSTEM_TENANT_ID,
  type ToolCallEvent,
  type ToolCallStatus,
  transitionToolCall,
} from '@dawwen/core';
import { and, asc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import type { Database, Transaction } from './database.js';
import { agent_tool_calls, tenants } from './schema/index.js';

export type ToolCallRow = typeof agent_tool_calls.$inferSelect;
export type NewToolCall = typeof agent_tool_calls.$inferInsert;

/** A move the state machine does not allow: a bug of the caller, never an expected outcome. */
export class IllegalToolCallMove extends Error {
  constructor(
    readonly from: ToolCallStatus,
    readonly event: ToolCallEvent,
  ) {
    super(`A tool call cannot ${event} from ${from}`);
    this.name = 'IllegalToolCallMove';
  }
}

/**
 * Records a call where `proposed` went at once (held, executed or failed), or as `proposed`. The idempotency key is
 * unique: a retried step finds the row it recorded before and gets it back unchanged.
 */
export async function recordToolCall(tx: Transaction, call: NewToolCall): Promise<ToolCallRow> {
  const [inserted] = await tx
    .insert(agent_tool_calls)
    // A call refused without arguments (none sent, or not JSON) keeps the JSON value null: Drizzle would send a JS
    // null as SQL NULL, which the column refuses.
    .values({ ...call, args: call.args ?? sql`'null'::jsonb` })
    .onConflictDoNothing({
      target: [agent_tool_calls.tenant_id, agent_tool_calls.idempotency_key],
    })
    .returning();
  if (inserted) return inserted;
  const [existing] = await tx
    .select()
    .from(agent_tool_calls)
    .where(eq(agent_tool_calls.idempotency_key, call.idempotency_key));
  if (!existing) throw new Error('The tool call was neither inserted nor found');
  return existing;
}

/** The call, locked until the transaction ends; undefined when the tenant has no such call. */
export async function lockToolCall(tx: Transaction, id: string): Promise<ToolCallRow | undefined> {
  const [row] = await tx
    .select()
    .from(agent_tool_calls)
    .where(eq(agent_tool_calls.id, id))
    .for('update');
  return row;
}

/** The columns a move may set besides `status`. */
export type ToolCallPatch = Partial<
  Pick<
    NewToolCall,
    | 'result'
    | 'action_group_id'
    | 'escalations'
    | 'locked_fields'
    | 'preview'
    | 'entity_refs'
    | 'preview_fingerprint'
    | 'repreviewed_at'
    | 'card_version'
    | 'expires_at'
    | 'decided_at'
  >
>;

/**
 * Moves a call that this transaction holds (`lockToolCall`) by an event of the state machine. Throws
 * `IllegalToolCallMove` for a move the machine does not allow, so a caller that forgot to check cannot write one.
 */
export async function moveToolCall(
  tx: Transaction,
  call: Pick<ToolCallRow, 'id' | 'status'>,
  event: ToolCallEvent,
  patch: ToolCallPatch = {},
): Promise<ToolCallRow> {
  const move = transitionToolCall(call.status, event);
  if (!move.ok) throw new IllegalToolCallMove(call.status, event);
  const [row] = await tx
    .update(agent_tool_calls)
    .set({ ...patch, status: move.to })
    // The status it was read in: a caller that did not hold the row cannot move it from a status it no longer has.
    .where(and(eq(agent_tool_calls.id, call.id), eq(agent_tool_calls.status, call.status)))
    .returning();
  if (!row) throw new IllegalToolCallMove(call.status, event);
  return row;
}

/**
 * Expires up to `limit` waiting calls of the tenant whose window closed at `now` or before (the expiry job, E3 F3.4
 * Behavior 2), the oldest first. A call that a decision holds is skipped: the decision sees the window itself, and the
 * next run takes the call if it is still waiting. Returns the ids it expired.
 */
export async function expireDueToolCalls(
  tx: Transaction,
  { now, limit }: { now: Date; limit: number },
): Promise<string[]> {
  const due = tx
    .select({ id: agent_tool_calls.id })
    .from(agent_tool_calls)
    .where(
      and(
        eq(agent_tool_calls.status, 'awaiting_confirmation'),
        lte(agent_tool_calls.expires_at, now),
      ),
    )
    .orderBy(asc(agent_tool_calls.expires_at))
    .limit(limit)
    .for('update', { skipLocked: true });
  const rows = await tx
    .update(agent_tool_calls)
    .set({ status: 'expired', decided_at: now })
    .where(
      and(
        inArray(agent_tool_calls.id, due),
        // Taken under the lock: a row an approve moved in between is not waiting any more.
        eq(agent_tool_calls.status, 'awaiting_confirmation'),
      ),
    )
    .returning({ id: agent_tool_calls.id });
  return rows.map(({ id }) => id);
}

/**
 * Expires the calls of the conversation that wait for the owner and whose card shows one of `entityRefs`, when a newer
 * turn changed those rows (E3 F3.4 Behavior 2): the card no longer says what an approve would do. Calls of the same
 * turn stay: their cards are one decision, and an approve re-reads the rows anyway. Returns the ids it expired.
 */
export async function expireOverlappingToolCalls(
  tx: Transaction,
  {
    conversationId,
    turnId,
    entityRefs,
    now,
  }: { conversationId: string; turnId: string; entityRefs: readonly string[]; now: Date },
): Promise<string[]> {
  if (entityRefs.length === 0) return [];
  const rows = await tx
    .update(agent_tool_calls)
    .set({ status: 'expired', decided_at: now })
    .where(
      and(
        eq(agent_tool_calls.conversation_id, conversationId),
        eq(agent_tool_calls.status, 'awaiting_confirmation'),
        ne(agent_tool_calls.turn_id, turnId),
        sql`${agent_tool_calls.entity_refs} && ${sql.param([...entityRefs])}::text[]`,
      ),
    )
    .returning({ id: agent_tool_calls.id });
  return rows.map(({ id }) => id);
}

/** The rows an action group changed, as `entity_type:entity_id`: what a newer turn touched. */
export async function entityRefsOfGroup(tx: Transaction, groupId: string): Promise<string[]> {
  const { rows } = await tx.execute<{ ref: string }>(
    sql`SELECT DISTINCT entity_type || ':' || entity_id AS ref FROM action_log WHERE group_id = ${groupId}`,
  );
  return rows.map(({ ref }) => ref);
}

/**
 * The tenants the expiry job visits, in a stable order. `agent_tool_calls` holds the owner's text, so `dawwen_ops` may
 * not scan it across tenants (`JOBS_READABLE`); the job asks each tenant under its own row-level security, where the
 * partial index of waiting calls makes an idle tenant one index probe.
 */
export async function confirmationTenants(ops: Database): Promise<string[]> {
  const rows = await ops.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
    tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(ne(tenants.id, SYSTEM_TENANT_ID))
      .orderBy(asc(tenants.id)),
  );
  return rows.map(({ id }) => id);
}
