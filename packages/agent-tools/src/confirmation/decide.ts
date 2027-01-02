// SPDX-License-Identifier: AGPL-3.0-only
// The owner's decision on a confirmation card (E3 F3.4 Behaviors 2 and 4, T3.4-02): approve or reject one waiting call.
// In one transaction of the owner's tenant:
//
//   1. the agent's write lock of the owner, then the call's row lock: every path takes them in this order, so a decision
//      never deadlocks with a model call, and two decisions on the same call serialize;
//   2. the state machine on what the lock shows: not waiting any more, or waiting with a newer card than the one decided
//      on → nothing changes (`conflict`, or `expired`);
//      waiting past its window → `expired` ("الطلب ده خلص وقته — أعيده؟");
//   3. reject → `rejected`, data untouched (AC1);
//   4. approve → `approved`, and the executor runs the call in the same transaction with what the card showed. It reads
//      the rows of the card again: if one changed since, nothing is written and the call goes back to the owner with a
//      new card and a new window (`repreview`, AC2); otherwise `executed` (one action group) or `failed`.
//
// The confirm route (T3.4-03) adds the Idempotency-Key replay, the conversation lock, partial approval and the SSE that
// resumes the turn; the unique execution row of T3.2-17 is the last guarantee against a second run.
import { confirmationExpiresAt, type Decision, decideToolCall } from '@dawwen/core';
import { lockAgentWrites, lockToolCall, moveToolCall, type ToolCallRow } from '@dawwen/db';
import {
  type ExecutorDependencies,
  executeToolCallIn,
  type ToolCallRequest,
  type TurnContext,
} from '../executor/execute.js';
import type { Approval } from '../executor/gates.js';
import {
  type Escalation,
  ESCALATIONS,
  modelResultOf,
  type ToolCallOutcome,
} from '../executor/outcome.js';

export interface ConfirmRequest {
  toolCallId: string;
  decision: Decision;
  /**
   * The `card_version` of the card the owner decided on (synced with the call). A decision on an older card than the
   * one waiting changes nothing (`conflict`): a second approve of a card that the first one re-issued must not approve
   * the new card, which the owner never saw.
   */
  cardVersion: number;
  /**
   * The paused turn's policy as the server rebuilt it (channel, taint, this step's allow-list, the conversation's
   * workspace). The turn's id comes from the call's row, and the owner from the session.
   */
  turn: Omit<TurnContext, 'approval' | 'turnId'>;
}

/** What the decision did. `call` is the row as it is after it, for the card and for a `409` with the current state. */
export type ConfirmResult =
  | { status: 'not_found' }
  /** The call is not waiting for the owner (decided already, executed…), or waits with a newer card: nothing changed. */
  | { status: 'conflict'; call: ToolCallRow }
  /** The window had closed: the call is `expired`, nothing ran. */
  | { status: 'expired'; call: ToolCallRow }
  | { status: 'rejected'; call: ToolCallRow }
  | { status: 'executed' | 'failed'; call: ToolCallRow; outcome: ToolCallOutcome }
  /** A row the card showed had changed: nothing ran, a new card waits for the owner. */
  | { status: 'repreviewed'; call: ToolCallRow; outcome: ToolCallOutcome };

export async function confirmToolCall(
  request: ConfirmRequest,
  deps: ExecutorDependencies,
): Promise<ConfirmResult> {
  const { session } = request.turn;
  return deps.db.withTenant(session, async (tx): Promise<ConfirmResult> => {
    await lockAgentWrites(tx, session.tenantId, session.userId);
    const call = await lockToolCall(tx, request.toolCallId);
    // Another user's call of the same tenant is not theirs to decide.
    if (!call || call.user_id !== session.userId) return { status: 'not_found' };
    const now = deps.now();
    const decided = decideToolCall(
      { status: call.status, expiresAt: call.expires_at, cardVersion: call.card_version },
      { decision: request.decision, cardVersion: request.cardVersion },
      now,
    );
    if (!decided.ok) {
      if (decided.reason === 'expired') {
        return {
          status: 'expired',
          call: await moveToolCall(tx, call, 'expire', { decided_at: now }),
        };
      }
      return { status: call.status === 'expired' ? 'expired' : 'conflict', call };
    }
    if (decided.to === 'rejected') {
      return {
        status: 'rejected',
        call: await moveToolCall(tx, call, 'reject', { decided_at: now }),
      };
    }

    const approved = await moveToolCall(tx, call, 'approve', { decided_at: now });
    const turn: TurnContext = {
      ...request.turn,
      turnId: approved.turn_id,
      approval: approvalOf(approved),
    };
    const outcome = await executeToolCallIn(tx, requestOf(approved), turn, deps);
    if (outcome.toolCallId !== approved.id) {
      throw new Error('The stored call does not match its idempotency key');
    }
    switch (outcome.status) {
      case 'executed':
        return {
          status: 'executed',
          outcome,
          call: await moveToolCall(tx, approved, 'execute', {
            result: modelResultOf(outcome),
            action_group_id: outcome.actionGroupId ?? null,
          }),
        };
      case 'awaiting_confirmation':
        return {
          status: 'repreviewed',
          outcome,
          call: await moveToolCall(tx, approved, 'repreview', {
            escalations: [...outcome.escalations],
            locked_fields: [...outcome.lockedFields],
            preview: outcome.preview,
            entity_refs: [...outcome.snapshot.entityRefs],
            preview_fingerprint: outcome.snapshot.fingerprint,
            repreviewed_at: now,
            card_version: approved.card_version + 1,
            expires_at: confirmationExpiresAt(now),
            decided_at: null,
          }),
        };
      case 'rejected':
      case 'failed':
        return {
          status: 'failed',
          outcome,
          call: await moveToolCall(tx, approved, 'fail', { result: modelResultOf(outcome) }),
        };
    }
  });
}

/** The stored call as the model made it: the executor derives the same key and id from its position. */
const requestOf = (call: ToolCallRow): ToolCallRequest => ({
  name: call.tool_name.replaceAll('.', '__'),
  args: call.args,
  conversationId: call.conversation_id,
  messageId: call.message_id,
  index: call.call_index,
});

const isEscalation = (value: string): value is Escalation =>
  (ESCALATIONS as readonly string[]).includes(value);

/** What the card the owner approved showed. */
function approvalOf(call: ToolCallRow): Approval {
  if (call.preview_fingerprint === null)
    throw new Error('A waiting call has no preview fingerprint');
  return {
    escalations: call.escalations.filter(isEscalation),
    lockedFields: call.locked_fields,
    snapshot: { entityRefs: call.entity_refs, fingerprint: call.preview_fingerprint },
  };
}
