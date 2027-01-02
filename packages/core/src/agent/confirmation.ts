// SPDX-License-Identifier: AGPL-3.0-only
// The confirmation state machine of agent tool calls (E3 F3.4 Behavior 2, 02-architecture §2.9, T3.4-02), as pure
// functions. The state lives in Postgres (`agent_tool_calls.status`), never in API memory: packages/db moves it under
// a row lock with these rules, and a trigger of migration 0042 refuses any other move, so a bug in a caller cannot
// skip the owner.
//
//   proposed ──hold──▶ awaiting_confirmation ──approve──▶ approved ──execute──▶ executed
//      │                  │   │   ▲                          │  │
//      │                  │   │   └──────── repreview ───────┘  └──fail──▶ failed
//      │                  │   └──reject──▶ rejected
//      │                  └──expire──▶ expired
//      └──execute / fail──▶ executed / failed      (a call that needs no owner)
//
// `repreview`: on approve, the executor re-read the rows the card showed and one had changed (or the run found a reason
// the card did not show), so the call goes back to the owner with a new card instead of writing over the change.
// `cancelled` is a value of the column for the 5 s cancel window of a voice-confirmed `external` call (T3.4-06), which
// adds its move; no move of this machine reaches it yet.
import { z } from 'zod';

export const TOOL_CALL_STATUSES = Object.freeze([
  'proposed',
  'awaiting_confirmation',
  'approved',
  'rejected',
  'executed',
  'failed',
  'expired',
  'cancelled',
] as const);

export const toolCallStatusSchema = z.enum(TOOL_CALL_STATUSES);
export type ToolCallStatus = z.infer<typeof toolCallStatusSchema>;

export const TOOL_CALL_EVENTS = Object.freeze([
  'hold',
  'approve',
  'reject',
  'expire',
  'execute',
  'fail',
  'repreview',
] as const);

export type ToolCallEvent = (typeof TOOL_CALL_EVENTS)[number];

/** Every legal move: from a status, by an event, to a status. Nothing else moves a call. */
export const TOOL_CALL_TRANSITIONS: Readonly<
  Partial<Record<ToolCallStatus, Readonly<Partial<Record<ToolCallEvent, ToolCallStatus>>>>>
> = Object.freeze({
  proposed: { hold: 'awaiting_confirmation', execute: 'executed', fail: 'failed' },
  awaiting_confirmation: { approve: 'approved', reject: 'rejected', expire: 'expired' },
  approved: { execute: 'executed', fail: 'failed', repreview: 'awaiting_confirmation' },
});

/** The statuses a call never leaves. */
export const TERMINAL_TOOL_CALL_STATUSES: readonly ToolCallStatus[] = Object.freeze(
  TOOL_CALL_STATUSES.filter((status) => TOOL_CALL_TRANSITIONS[status] === undefined),
);

/** The pairs `from → to` that some event allows: the same list the database trigger holds. */
export const TOOL_CALL_MOVES: readonly (readonly [ToolCallStatus, ToolCallStatus])[] =
  Object.freeze(
    Object.entries(TOOL_CALL_TRANSITIONS).flatMap(([from, events]) =>
      Object.values(events).map((to) => [from as ToolCallStatus, to] as const),
    ),
  );

export type ToolCallTransition =
  { ok: true; to: ToolCallStatus } | { ok: false; from: ToolCallStatus; event: ToolCallEvent };

/** Where an event takes a call, or why it cannot: the status it is in allows no such move. */
export function transitionToolCall(from: ToolCallStatus, event: ToolCallEvent): ToolCallTransition {
  const to = TOOL_CALL_TRANSITIONS[from]?.[event];
  return to === undefined ? { ok: false, from, event } : { ok: true, to };
}

/** How long the owner has to decide (E3 F3.4 Behavior 2): 24 hours from the moment the card is shown. */
export const CONFIRMATION_TTL_MS = 24 * 60 * 60 * 1000;

/** The end of the window of a card shown at `shownAt`. A re-issued card (stale preview) gets a new window. */
export const confirmationExpiresAt = (shownAt: Date): Date =>
  new Date(shownAt.getTime() + CONFIRMATION_TTL_MS);

/**
 * The window is closed at `expires_at` itself: an approve at that instant is late. One rule for the confirm path and
 * the expiry job, so the two never disagree about the same instant.
 */
export const isConfirmationExpired = (expiresAt: Date, now: Date): boolean =>
  now.getTime() >= expiresAt.getTime();

export type Decision = 'approve' | 'reject';

/** The owner's decision on a card, as the server sees the call now. */
/** The owner's decision, on the card they saw: its `card_version`, which a re-issued card moves on. */
export interface DecisionRequest {
  decision: Decision;
  cardVersion: number;
}

export type DecisionResult =
  | { ok: true; to: 'approved' | 'rejected' }
  /** The card's window closed before the decision: the call is `expired` now, nothing runs. */
  | { ok: false; reason: 'expired' }
  /** The call is not waiting for the owner any more (decided already, executed, expired…): nothing changes. */
  | { ok: false; reason: 'not_awaiting'; status: ToolCallStatus }
  /**
   * The call waits, but with a newer card than the one decided on (it was re-issued because a row changed): the
   * decision was about data that is no longer there, so nothing changes and the owner sees the new card.
   */
  | { ok: false; reason: 'card_changed'; cardVersion: number };

/**
 * What a decision does to a call in `status` whose card closes at `expiresAt` (E3 F3.4 Behavior 4 step 2). A decision
 * binds to the card it was made on: two approvals of an old card race, the first re-issues it, and the second must not
 * approve the new card it never saw. An approve that arrives after the window is never an approve: the call expires
 * instead ("الطلب ده خلص وقته — أعيده؟"), even if the expiry job has not reached it yet.
 */
export function decideToolCall(
  call: { status: ToolCallStatus; expiresAt: Date | null; cardVersion: number },
  { decision, cardVersion }: DecisionRequest,
  now: Date,
): DecisionResult {
  if (call.status !== 'awaiting_confirmation') {
    return { ok: false, reason: 'not_awaiting', status: call.status };
  }
  if (call.cardVersion !== cardVersion) {
    return { ok: false, reason: 'card_changed', cardVersion: call.cardVersion };
  }
  if (call.expiresAt === null || isConfirmationExpired(call.expiresAt, now)) {
    return { ok: false, reason: 'expired' };
  }
  return { ok: true, to: decision === 'approve' ? 'approved' : 'rejected' };
}

/** `entity_type:entity_id`, the key of one row a card shows. */
export const entityRefOf = (entityType: string, entityId: string): string =>
  `${entityType}:${entityId}`;
