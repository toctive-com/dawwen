// SPDX-License-Identifier: AGPL-3.0-only
// Handles, not UUIDs (E3 F3.2 Behavior 3a): a tool argument that names an entity is a short handle such as `I12`, issued
// in an earlier result of the conversation. The executor resolves it to the UUID before the command runs. The kinds
// and patterns are core's (`@dawwen/core` agent/handles), shared with `agent_handles` and the SSE tool events.
import { HANDLE, HANDLE_KINDS, type HandleKind, handlePatternOf } from '@dawwen/core';
import { z } from 'zod';

export { HANDLE, HANDLE_KINDS, type HandleKind, handlePatternOf };

/**
 * The kind of each type that `handleOf` made, by its zod definition: a copy with another description (`.describe()`,
 * `.meta()`) shares the definition, so it stays a handle. The executor finds the handles of an input by it.
 */
const KIND_OF_DEF = new WeakMap<object, HandleKind>();

const defOf = (type: z.ZodType): object => (type as unknown as { def: object }).def;

/** The kind of a type that `handleOf` made (or a copy of it with another description), or undefined. */
export const handleKindOfType = (type: z.ZodType): HandleKind | undefined =>
  KIND_OF_DEF.get(defOf(type));

/**
 * The zod type of an argument that names an entity of this kind (`HandleOf(kind)` of Behavior 3a). Its description
 * tells the model where the handle comes from; another description may replace it.
 */
export const handleOf = (kind: HandleKind) => {
  const type = z
    .string()
    .regex(handlePatternOf(kind))
    .describe(
      `${kind.replaceAll('_', ' ')} handle from an earlier result, like ${HANDLE_KINDS[kind]}12`,
    );
  KIND_OF_DEF.set(defOf(type), kind);
  return type;
};
