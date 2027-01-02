// SPDX-License-Identifier: AGPL-3.0-only
// Handles, not UUIDs (E3 F3.2 Behavior 3a, 02-architecture §2.9): the model names an entity by a short handle such as
// `I12`, issued in an earlier result of the conversation, and never by its UUID. The kinds live in core because the
// tool schemas of `@dawwen/agent-tools`, the `agent_handles` table of `@dawwen/db` (its `agent_handle_kind` enum) and the
// SSE tool events that clients read all name them, and core imports no other package (02 §1 rule 1).
import { z } from 'zod';

/**
 * The entities a handle can name, by the letter of their handles. A tool owner adds a kind with its table row, and a
 * migration adds the value to `agent_handle_kind`.
 */
export const HANDLE_KINDS = Object.freeze({
  item: 'I',
  person: 'P',
  workspace: 'W',
  project: 'J',
  goal: 'G',
  action_group: 'A',
  calendar_event: 'E',
  delegation: 'D',
  reminder: 'R',
  plan_entry: 'L',
} as const);

export type HandleKind = keyof typeof HANDLE_KINDS;

export const handleKindSchema = z.enum(Object.keys(HANDLE_KINDS) as [HandleKind, ...HandleKind[]]);

/** Any handle: one capital letter and up to six digits. Strict-schema compatible (Behavior 7). */
export const HANDLE = /^[A-Z]\d{1,6}$/;

/**
 * A handle as the allocator writes it: a number from 1 without leading zeros (`agent_handles_handle_check`). `I0` and
 * `I01` match `HANDLE` but are never issued, so they are malformed, not hallucinated.
 */
export const CANONICAL_HANDLE = /^[A-Z][1-9]\d{0,5}$/;

/** The largest number of a handle: six digits. */
export const HANDLE_MAX = 999_999;

/** The pattern of the handles of one kind. */
export const handlePatternOf = (kind: HandleKind): RegExp =>
  new RegExp(`^${HANDLE_KINDS[kind]}\\d{1,6}$`);

/** The handle of the n-th entity of a kind in a conversation, from 1. */
export const handleAt = (kind: HandleKind, n: number): string => {
  if (!Number.isSafeInteger(n) || n < 1 || n > HANDLE_MAX) {
    throw new RangeError(`No handle number ${n}`);
  }
  return `${HANDLE_KINDS[kind]}${n}`;
};

/**
 * Why the executor refused an entity argument (Behavior 3a), as counted on the F0.8 dashboard:
 * `malformed_id`: not a handle of that kind at all (a raw UUID, a title, another format, a handle of another kind);
 * `hallucinated_ref`: a well-formed handle of the right kind that this conversation never issued.
 */
export const HANDLE_REJECTIONS = Object.freeze(['malformed_id', 'hallucinated_ref'] as const);
export type HandleRejection = (typeof HANDLE_REJECTIONS)[number];
