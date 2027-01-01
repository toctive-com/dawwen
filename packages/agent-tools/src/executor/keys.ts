// SPDX-License-Identifier: AGPL-3.0-only
// The identity of one tool call (02-architecture §5.4, E3 F3.2 Behavior 3): the same call of the same message gets the
// same key and id on every try, on any API replica, so running it again returns what it did the first time.
import { deterministicId } from '@dawwen/core';
import { createHash } from 'node:crypto';

/** Where a call sits: the n-th tool call (from 0) of one assistant message of one conversation. */
export interface CallPosition {
  conversationId: string;
  messageId: string;
  index: number;
}

/** `sha256(conversation_id, message_id, tool_call_index)` as hex: `agent_tool_calls.idempotency_key`. */
export function idempotencyKeyOf({ conversationId, messageId, index }: CallPosition): string {
  if (!Number.isInteger(index) || index < 0) throw new TypeError('index is not a call position');
  // As JSON, so that no two positions give the same text.
  return createHash('sha256')
    .update(JSON.stringify([conversationId, messageId, index]))
    .digest('hex');
}

/**
 * The id of the call: a UUIDv5 of the tenant and the key, the same on every try. Its action group names it in
 * `source_ref.tool_call_id`, which is how a replay finds what the call did; the `agent_tool_calls` row (F3.1/F3.4) takes
 * the same id.
 */
export const toolCallIdOf = (tenantId: string, idempotencyKey: string): string =>
  deterministicId(tenantId, 'agent_tool_calls', idempotencyKey);
