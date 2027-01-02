// SPDX-License-Identifier: AGPL-3.0-only
// The SSE events of one tool call (02-architecture §4.3, E3 F3.2 Behavior 3a "UI"): the model-facing handle form, and a
// `ui` payload with the ids behind the handles of that event only, for chips and deep links. The runner streams them;
// the client never gets the conversation's map.
import {
  type Json,
  type ToolCallEvent,
  toolCallEventSchema,
  type ToolResultEvent,
  toolResultEventSchema,
} from '@dawwen/core';
import type { ExecutedToolCall, ToolCallRequest } from './execute.js';
import { modelResultOf } from './outcome.js';

/** `tool.call` and `tool.result` of a call the executor answered. */
export function toolEventsOf(
  call: Pick<ToolCallRequest, 'args'>,
  outcome: ExecutedToolCall,
): { call: ToolCallEvent; result: ToolResultEvent } {
  const resolved = outcome.status === 'executed' || outcome.status === 'awaiting_confirmation';
  const name = outcome.toolName;
  return {
    call: toolCallEventSchema.parse({
      type: 'tool.call',
      tool_call_id: outcome.toolCallId,
      name,
      risk: resolved ? outcome.risk : null,
      args: (call.args ?? null) as Json,
      ui: { args: resolved ? outcome.input : null, entities: [...outcome.handles.args] },
    }),
    result: toolResultEventSchema.parse({
      type: 'tool.result',
      tool_call_id: outcome.toolCallId,
      name,
      status: outcome.status,
      result: modelResultOf(outcome),
      ui: { entities: [...outcome.handles.result] },
    }),
  };
}
