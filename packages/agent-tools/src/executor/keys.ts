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

/** JSON with the keys of every object in order, so the same arguments give the same text whatever their order. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, one]) => one !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, one]) => `${JSON.stringify(key)}:${stableJson(one)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * `sha256` of the tool and its validated arguments, as hex. The action group of a call keeps it with the tool name, so
 * a replay of the key with another tool or other arguments (a retried step that the model wrote differently) is
 * refused instead of answered with the result of a call it did not make.
 */
export const argsHashOf = (toolName: string, input: unknown): string =>
  createHash('sha256')
    .update(stableJson([toolName, input]))
    .digest('hex');
