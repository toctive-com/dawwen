// SPDX-License-Identifier: AGPL-3.0-only
// What the executor of the agent tools (E3 F3.2 Behavior 3, T3.2-03) reads of the history: the action group a tool call
// wrote, the writes of the agent so far, and the owner's locks of the items a call changes. Every query runs inside
// `withTenant()`, so row-level security keeps it to one tenant.
import type { Change, Row } from '@dawwen/core';
import { and, asc, count, eq, gte, inArray, sql } from 'drizzle-orm';
import type { Transaction } from './database.js';
import { action_groups, action_log, item_field_locks } from './schema/index.js';

/**
 * Serializes the agent's writes of one user until the transaction ends. Under it, "has this call run?" and "how many
 * writes so far?" stay true until the commit, so a replayed call runs once and two calls cannot both take the last
 * write under a cap. The owner's screens do not take it: it orders agent writes only.
 */
export async function lockAgentWrites(tx: Transaction, tenantId: string, userId: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`agent-writes:${tenantId}:${userId}`}, 0))`,
  );
}

export interface AgentCallGroup {
  groupId: string;
  /** What the call recorded of itself: `tool_call_id`, `turn_id`, `tool_name`, `args_hash`… */
  sourceRef: Record<string, unknown>;
  changes: Change[];
}

/**
 * The group of the agent that a tool call of this user wrote, with its changes in order; undefined when it has not run.
 * The user narrows the search to the `(tenant_id, user_id, created_at)` index; `agent_tool_calls.idempotency_key`
 * (UNIQUE, T3.1) replaces this lookup once it exists.
 */
export async function agentCallGroup(
  tx: Transaction,
  { userId, toolCallId }: { userId: string; toolCallId: string },
): Promise<AgentCallGroup | undefined> {
  const [group] = await tx
    .select({ id: action_groups.id, source_ref: action_groups.source_ref })
    .from(action_groups)
    .where(
      and(
        eq(action_groups.user_id, userId),
        eq(action_groups.source, 'agent'),
        sql`${action_groups.source_ref} ->> 'tool_call_id' = ${toolCallId}`,
      ),
    )
    .limit(1);
  if (!group) return undefined;
  const rows = await tx
    .select({
      entity_type: action_log.entity_type,
      entity_id: action_log.entity_id,
      before: action_log.before,
      after: action_log.after,
    })
    .from(action_log)
    .where(eq(action_log.group_id, group.id))
    .orderBy(asc(action_log.seq));
  return {
    groupId: group.id,
    sourceRef: group.source_ref ?? {},
    changes: rows.map((row) => ({
      ...row,
      before: row.before ?? null,
      after: row.after ?? {},
    })),
  };
}

export interface AgentWrites {
  /** Groups the agent wrote in this turn. */
  turn: number;
  /** Groups the agent wrote for this user since `since`. */
  recent: number;
}

/** How many writes (one action group each) the agent made in a turn, and for a user since a moment. */
export async function countAgentWrites(
  tx: Transaction,
  { userId, turnId, since }: { userId: string; turnId: string; since: Date },
): Promise<AgentWrites> {
  const [row] = await tx
    .select({
      recent: count(),
      turn: sql<number>`count(*) FILTER (WHERE ${action_groups.source_ref} ->> 'turn_id' = ${turnId})::int`,
    })
    .from(action_groups)
    .where(
      and(
        eq(action_groups.source, 'agent'),
        eq(action_groups.user_id, userId),
        gte(action_groups.created_at, since),
      ),
    );
  return { turn: row?.turn ?? 0, recent: row?.recent ?? 0 };
}

/** The lock rows of these items, as they are in this transaction: `unlocked_at` null is a lock that holds. */
export async function itemLocksOf(tx: Transaction, itemIds: readonly string[]): Promise<Row[]> {
  if (itemIds.length === 0) return [];
  const rows = await tx
    .select({
      id: item_field_locks.id,
      item_id: item_field_locks.item_id,
      field: item_field_locks.field,
      unlocked_at: item_field_locks.unlocked_at,
    })
    .from(item_field_locks)
    .where(inArray(item_field_locks.item_id, [...new Set(itemIds)]));
  return rows.map((row) => ({
    ...row,
    unlocked_at: row.unlocked_at instanceof Date ? row.unlocked_at.toISOString() : row.unlocked_at,
  }));
}
