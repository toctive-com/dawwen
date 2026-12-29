// SPDX-License-Identifier: AGPL-3.0-only
// What a review decision and a capture request may hold (02-architecture §2.5, §3.4 rule 12, E2 F2.9). The database
// checks the same (packages/db review.ts); a device has no constraints and checks these through DEVICE_ROWS (§3.4.2).
import type { CaptureRequestKind, ReviewDecision } from './enums.js';

/**
 * A pipeline stage named by `capture.reprocess` (`stt`, `extract`, …). The pipeline owns the list (F2.1); the database
 * keeps only the form, so a new stage needs no migration.
 */
export const CAPTURE_STAGE_PATTERN = '^[a-z][a-z0-9_]*$';

/** The longest id of a clarification option (`proposed.clarifications[].options[].id`, F2.9). */
export const REVIEW_OPTION_ID_MAX = 64;

/** The columns of a review decision that the decision itself decides about. */
export interface ReviewDecisionFields {
  decision: ReviewDecision;
  edited_payload: unknown;
  option_id: string | null;
}

/** `edit` carries the edited item and only `edit` does; `answer` names its option and only `answer` does. */
export function reviewDecisionHolds({
  decision,
  edited_payload,
  option_id,
}: ReviewDecisionFields): boolean {
  return (
    (decision === 'edit') === (edited_payload !== null) &&
    (decision === 'answer') === (option_id !== null)
  );
}

/** Reprocessing names the stage to run from, retry may, and the other requests have none. */
export function captureRequestStageHolds(
  kind: CaptureRequestKind,
  from_stage: string | null,
): boolean {
  switch (kind) {
    case 'reprocess':
      return from_stage !== null;
    case 'retry':
      return true;
    case 'needs_review':
    case 'audio_missing':
      return from_stage === null;
  }
}
