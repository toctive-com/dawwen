// SPDX-License-Identifier: AGPL-3.0-only
// The trigger interface of proactive nudges (E3 F3.7 Behavior 1). A trigger is deterministic code: it reads the
// tenant's rows and proposes candidates; whether and when one reaches the owner is the policy's decision (F4.3
// `decide()`, T3.7-03), and its text the composer's (T3.7-04). Triggers register in `registry.ts`, one per kind.
import { NUDGE_KEY_PATTERN, type NudgeKind, type NudgeSchedule } from '@dawwen/core';
import type { Transaction } from '@dawwen/db';
import { z } from 'zod';

/**
 * When a trigger is evaluated for a user (`core/notifications/nudge-schedule.ts`): every `minutes` on a grid from the
 * epoch, or daily at a wall-clock time in the user's zone; on every day, the user's work days or fixed weekdays. The
 * materializer (materialize.ts) and the tick turn it into UTC times with the user's zone, work days and prayer holds.
 */
export { type NudgeSchedule, nudgeScheduleSchema } from '@dawwen/core';

/** The longest a per-subject cooldown may be: 30 days. */
const MAX_COOLDOWN_H = 720;
/** Per-subject cooldown when the trigger gives none (F3.7 Behavior 3). */
export const DEFAULT_COOLDOWN_H = 72;

/**
 * One nudge a trigger proposes (F3.7 Behavior 1). `subject` is the row it is about, stored as the notification's
 * `related_entity`; `dedupe_key` is unique within the kind and names the occasion (an item and its due day), so the
 * same nudge is never stored twice; `data` is what the composer needs, ids and numbers, never the user's text.
 */
export const candidateSchema = z.object({
  subject: z.object({ type: z.string().regex(/^[a-z][a-z_]*$/), id: z.uuid() }),
  score: z.number().min(0).max(1),
  dedupe_key: z.string().regex(NUDGE_KEY_PATTERN),
  cooldown_h: z.int().min(0).max(MAX_COOLDOWN_H).default(DEFAULT_COOLDOWN_H),
  data: z.record(z.string(), z.unknown()).default({}),
});
/** What a trigger returns. */
export type Candidate = z.input<typeof candidateSchema>;
/** A candidate after validation, with its defaults. */
export type ValidCandidate = z.output<typeof candidateSchema>;

/** What a trigger sees when it is evaluated for one user. */
export interface EvaluationContext {
  tenantId: string;
  userId: string;
  /** The transaction of the evaluation, in the tenant's scope: row-level security keeps every other tenant out. */
  tx: Transaction;
  /** The time the run was due. With the run, it names the evaluation; a retry has the same one. */
  dueAt: Date;
  /** The time of the evaluation, to judge what is true now (an item completed meanwhile proposes nothing). */
  now: Date;
  /** The user's IANA zone (`user_settings.timezone`). */
  zone: string;
}

export interface NudgeTrigger {
  /** The `nudge_rules.kind` it serves; unique in the registry. */
  readonly kind: NudgeKind;
  readonly schedule: NudgeSchedule;
  /**
   * How late a run may still start; an older one is skipped, so a worker that was down sends no burst of missed nudges
   * (02-architecture §7.2, F3.7 "Edge cases"). Default 120 minutes.
   */
  readonly graceMinutes?: number;
  evaluate: (context: EvaluationContext) => Promise<readonly Candidate[]>;
}

/** The grace of §7.2 (brief: 2 h) and of F3.7 ("drop if > 2 h late"). */
export const DEFAULT_GRACE_MINUTES = 120;
