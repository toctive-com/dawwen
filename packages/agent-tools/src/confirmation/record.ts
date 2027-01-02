// SPDX-License-Identifier: AGPL-3.0-only
// Persists what the executor answered for one model call as its `agent_tool_calls` row (02-architecture §2.9, E3 F3.4
// Behavior 2, T3.4-02): `proposed` goes at once to `executed`, `failed` or `awaiting_confirmation`, and a held call gets
// its card (preview, reasons, the rows it shows and their fingerprint) and its 24 h window. An executed call of a newer
// turn expires the waiting cards of the conversation that show a row it changed.
import { confirmationExpiresAt } from '@dawwen/core';
import {
  entityRefsOfGroup,
  expireOverlappingToolCalls,
  type NewToolCall,
  recordToolCall,
  type ToolCallRow,
  type Transaction,
} from '@dawwen/db';
import type { ToolCallRequest, TurnContext } from '../executor/execute.js';
import { modelResultOf, type ToolCallOutcome } from '../executor/outcome.js';

/** The row of a call as the executor answered it, before anything else moved it. */
export function toolCallRowOf(
  request: ToolCallRequest,
  turn: TurnContext,
  outcome: ToolCallOutcome,
  now: Date,
): NewToolCall {
  const base = {
    id: outcome.toolCallId,
    tenant_id: turn.session.tenantId,
    user_id: turn.session.userId,
    conversation_id: request.conversationId,
    turn_id: turn.turnId,
    message_id: request.messageId,
    call_index: request.index,
    // The dotted name of the catalog, or the wire name the model made up.
    tool_name: outcome.toolName ?? request.name,
    idempotency_key: outcome.idempotencyKey,
    tainted: turn.tainted,
    result: modelResultOf(outcome),
  } satisfies Partial<NewToolCall>;
  switch (outcome.status) {
    case 'executed':
      return {
        ...base,
        args: outcome.input,
        risk: outcome.risk,
        status: 'executed',
        action_group_id: outcome.actionGroupId ?? null,
      };
    case 'awaiting_confirmation':
      return {
        ...base,
        args: outcome.input,
        risk: outcome.risk,
        status: 'awaiting_confirmation',
        escalations: [...outcome.escalations],
        locked_fields: [...outcome.lockedFields],
        preview: outcome.preview,
        entity_refs: [...outcome.snapshot.entityRefs],
        preview_fingerprint: outcome.snapshot.fingerprint,
        expires_at: confirmationExpiresAt(now),
      };
    case 'rejected':
    case 'failed':
      // Arguments the executor refused are kept as the model sent them (parsed JSON), for the audit.
      // Missing arguments are stored as the JSON value null (`recordToolCall`).
      return { ...base, args: request.args ?? null, risk: null, status: 'failed' };
  }
}

export interface RecordedCall {
  call: ToolCallRow;
  /** Waiting calls of older turns that this call's changes made out of date, now `expired`. */
  expired: string[];
}

/**
 * Records the outcome of a model call. A retried step finds its row and gets it back unchanged (the idempotency key is
 * unique). Run it in the transaction of the call, so a call and its row commit together.
 */
export async function recordToolCallOutcome(
  tx: Transaction,
  request: ToolCallRequest,
  turn: TurnContext,
  outcome: ToolCallOutcome,
  now: Date,
): Promise<RecordedCall> {
  const call = await recordToolCall(tx, toolCallRowOf(request, turn, outcome, now));
  const changed =
    outcome.status === 'executed' && outcome.actionGroupId !== undefined && !outcome.replayed
      ? await entityRefsOfGroup(tx, outcome.actionGroupId)
      : [];
  const expired = await expireOverlappingToolCalls(tx, {
    conversationId: request.conversationId,
    turnId: turn.turnId,
    entityRefs: changed,
    now,
  });
  return { call, expired };
}
