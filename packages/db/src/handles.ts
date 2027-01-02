// SPDX-License-Identifier: AGPL-3.0-only
// The handle layer of the agent tools (E3 F3.2 Behavior 3a, 02-architecture §2.9, T3.2-20): reads and writes
// `agent_handles`, the server-side map of a conversation from short handles (`I12`) to UUIDs. Every call runs inside
// `withTenant()`, so row-level security keeps it to one tenant.
//
// Allocation is monotonic per conversation and kind: the next number is one more than the largest ever issued, and rows
// are never deleted while their conversation lives (a purged entity keeps its row with `entity_id` NULL), so a number
// is never given twice. Issuing takes a transaction-scoped advisory lock of the conversation, so two tool calls of the
// same conversation on two replicas cannot both take the same number; it is held until the caller's transaction ends.
import { HANDLE_KINDS, HANDLE_MAX, handleAt, type HandleKind } from '@dawwen/core';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { assertUuid, type Transaction } from './database.js';
import { agent_handles } from './schema/handles.js';

/** The conversation a handle belongs to, and the turn that shows it. */
export interface HandleScope {
  tenantId: string;
  conversationId: string;
  /** The turn whose result issues new handles (`issued_turn_id`). */
  turnId: string;
}

export interface HandleEntityKey {
  kind: HandleKind;
  id: string;
}

/** What a handle of the conversation stands for. */
export interface IssuedHandle {
  kind: HandleKind;
  /** Null once the entity was hard-purged: the handle is taken but names nothing. */
  id: string | null;
  /** First shown inside a tainted result (02 §9.3.1). */
  tainted: boolean;
}

/** The key of an entity in the maps below. */
export const entityKeyOf = ({ kind, id }: HandleEntityKey): string => `${kind}:${id}`;

/**
 * The issued handles among these strings, in this conversation. A string that was never issued is not in the map; the
 * kind of each row tells a caller whether it names what the argument wants.
 */
export async function lookupHandles(
  tx: Transaction,
  conversationId: string,
  handles: readonly string[],
): Promise<Map<string, IssuedHandle>> {
  assertUuid('conversationId', conversationId);
  const found = new Map<string, IssuedHandle>();
  const wanted = [...new Set(handles)];
  if (wanted.length === 0) return found;
  const rows = await tx
    .select({
      handle: agent_handles.handle,
      kind: agent_handles.entity_kind,
      id: agent_handles.entity_id,
      tainted: agent_handles.tainted,
    })
    .from(agent_handles)
    .where(
      and(eq(agent_handles.conversation_id, conversationId), inArray(agent_handles.handle, wanted)),
    );
  for (const { handle, kind, id, tainted } of rows) found.set(handle, { kind, id, tainted });
  return found;
}

/**
 * The handle of each entity in the conversation: the one it has, or the next of its kind, issued now by the scope's
 * turn with `tainted` (the flag of a handle is set once, when it is first issued). Keys are `entityKeyOf`.
 */
export async function issueHandles(
  tx: Transaction,
  scope: HandleScope,
  entities: readonly HandleEntityKey[],
  { tainted }: { tainted: boolean },
): Promise<Map<string, string>> {
  const { tenantId, conversationId, turnId } = scope;
  assertUuid('tenantId', tenantId);
  assertUuid('conversationId', conversationId);
  assertUuid('turnId', turnId);
  const handles = new Map<string, string>();
  const unique = new Map(entities.map((entity) => [entityKeyOf(entity), entity]));
  if (unique.size === 0) return handles;
  for (const { id } of unique.values()) assertUuid('entity id', id);

  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`agent-handles:${conversationId}`}, 0))`,
  );
  const wanted = [...unique.values()];
  const kinds = [...new Set(wanted.map(({ kind }) => kind))];
  // The handles the entities have already, then the largest number of each kind: two indexed reads, whatever the size
  // of the conversation.
  const existing = await tx
    .select({
      handle: agent_handles.handle,
      kind: agent_handles.entity_kind,
      id: agent_handles.entity_id,
    })
    .from(agent_handles)
    .where(
      and(
        eq(agent_handles.conversation_id, conversationId),
        or(
          ...kinds.map((kind) =>
            and(
              eq(agent_handles.entity_kind, kind),
              inArray(
                agent_handles.entity_id,
                wanted.filter((entity) => entity.kind === kind).map(({ id }) => id),
              ),
            ),
          ),
        ),
      ),
    );
  for (const { handle, kind, id } of existing) {
    if (id !== null) handles.set(entityKeyOf({ kind, id }), handle);
  }
  const last = new Map<HandleKind, number>();
  if (handles.size < unique.size) {
    const counts = await tx
      .select({
        kind: agent_handles.entity_kind,
        last: sql<number>`max(substr(${agent_handles.handle}, 2)::int)`.mapWith(Number),
      })
      .from(agent_handles)
      .where(
        and(
          eq(agent_handles.conversation_id, conversationId),
          inArray(agent_handles.entity_kind, kinds),
        ),
      )
      .groupBy(agent_handles.entity_kind);
    for (const { kind, last: n } of counts) last.set(kind, n);
  }

  const rows: (typeof agent_handles.$inferInsert)[] = [];
  for (const [key, { kind, id }] of unique) {
    if (handles.has(key)) continue;
    const next = (last.get(kind) ?? 0) + 1;
    if (next > HANDLE_MAX) {
      throw new RangeError(`The conversation has used every ${HANDLE_KINDS[kind]} handle`);
    }
    last.set(kind, next);
    const handle = handleAt(kind, next);
    handles.set(key, handle);
    rows.push({
      conversation_id: conversationId,
      tenant_id: tenantId,
      handle,
      entity_kind: kind,
      entity_id: id,
      issued_turn_id: turnId,
      tainted,
    });
  }
  if (rows.length > 0) await tx.insert(agent_handles).values(rows);
  return handles;
}
