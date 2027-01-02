// SPDX-License-Identifier: AGPL-3.0-only
// The SSE events of a tool call (02-architecture §4.3, E3 F3.2 Behavior 3a "UI"): each carries two forms. The top-level
// fields are what the model sent and read, with handles (`I12`); `ui` holds the real ids behind the handles of that one
// event, for chips and deep links. The client never gets the conversation's whole map (`agent_handles`), only the
// entities of the event it renders. The confirm route and the activity log use UUIDs (clients are not models).
import { z } from 'zod';
import { AGENT_RISKS } from './risk.js';
import { HANDLE, handleKindSchema } from './handles.js';

const json: z.ZodType<unknown> = z.json();

/** One handle of the event and what it names. */
export const handleEntitySchema = z.strictObject({
  handle: z.string().regex(HANDLE),
  kind: handleKindSchema,
  id: z.uuid(),
});
export type HandleEntity = z.infer<typeof handleEntitySchema>;

export const toolCallEventSchema = z.strictObject({
  type: z.literal('tool.call'),
  tool_call_id: z.uuid(),
  /** The dotted name, or null when the model named no tool of the catalog. */
  name: z.string().nullable(),
  /** The risk of these arguments; null when the call was refused before it was known. */
  risk: z.enum(AGENT_RISKS).nullable(),
  /** The arguments as the model sent them: handles, never ids. */
  args: json,
  ui: z.strictObject({
    /** The validated arguments with their handles resolved to ids; null when they were refused. */
    args: json.nullable(),
    entities: z.array(handleEntitySchema),
  }),
});
export type ToolCallEvent = z.infer<typeof toolCallEventSchema>;

export const toolResultEventSchema = z.strictObject({
  type: z.literal('tool.result'),
  tool_call_id: z.uuid(),
  name: z.string().nullable(),
  status: z.enum(['executed', 'awaiting_confirmation', 'rejected', 'failed']),
  /** What the model read: handles, never ids. */
  result: json,
  ui: z.strictObject({
    /** The entities behind the handles of `result`. */
    entities: z.array(handleEntitySchema),
  }),
});
export type ToolResultEvent = z.infer<typeof toolResultEventSchema>;
