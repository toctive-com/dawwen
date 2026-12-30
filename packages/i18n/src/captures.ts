// SPDX-License-Identifier: AGPL-3.0-only
// The texts of a capture's processing: the timeline labels, a failed capture's title, explanation and action button,
// the "why is this slow?" sheet and the transcript view (E2 F2.1 Behaviors 2, 4a, 8a, 10; E1 F1.2). The states and
// codes are core's; a code without its texts here does not compile (captures.test.ts). Which button a code offers is
// core's `captureFailureAction`.
import type {
  CaptureFailureAction,
  CaptureFailureCode,
  CaptureProcessingState,
} from '@dawwen/core';
import { catalogs } from './catalogs.gen.js';
import type { I18n, MessageKey } from './translate.js';

type NameOf<Code extends string> = Code extends `E_${infer Name}` ? Lowercase<Name> : never;
type FailureName = NameOf<CaptureFailureCode> | 'unknown';

/** One label per state: a new state of core has no label until it is added here. */
const STATE_LABELS: Record<CaptureProcessingState, MessageKey> = {
  pending: 'captures.state.pending',
  normalizing: 'captures.state.normalizing',
  transcribing: 'captures.state.transcribing',
  cleaning: 'captures.state.cleaning',
  extracting: 'captures.state.extracting',
  routing: 'captures.state.routing',
  filed: 'captures.state.filed',
  needs_review: 'captures.state.needs_review',
  failed: 'captures.state.failed',
};

const ACTION_LABELS: Record<CaptureFailureAction | 'discard', MessageKey> = {
  retry: 'captures.action.retry',
  record_again: 'captures.action.record_again',
  discard: 'captures.action.discard',
};

/** The label of the timeline step that a capture is in. */
export const processingStateLabel = (
  { t }: Pick<I18n, 't'>,
  state: CaptureProcessingState,
): string => t(STATE_LABELS[state]);

/** The button of a failed capture (`captureFailureAction(code)` of core), or "delete the recording" (D-110). */
export const captureActionLabel = (
  { t }: Pick<I18n, 't'>,
  action: CaptureFailureAction | 'discard',
): string => t(ACTION_LABELS[action]);

/**
 * The title and explanation of `captures.failure_code`. A failed capture without a code, or with a code that a newer
 * server sent, gets the general text of 02 §6.4.
 */
export function captureFailureText(
  { t }: Pick<I18n, 't'>,
  code: string | null | undefined,
): { title: string; body: string } {
  const lower = (code ?? '').replace(/^E_/, '').toLowerCase();
  const name = (
    /^E_/.test(code ?? '') && Object.hasOwn(catalogs.en, `captures.failure_title.${lower}`)
      ? lower
      : 'unknown'
  ) as FailureName;
  return {
    title: t(`captures.failure_title.${name}`),
    body: t(`captures.failure_body.${name}`),
  };
}

/** The "why is this slow?" sheet of the processing timeline (E2 F2.1 Behavior 10, T2.1-10). */
export const slowSheetText = (
  { t }: Pick<I18n, 't'>,
  { attempt, online }: { attempt: number; online: boolean },
) => ({
  title: t('captures.slow.title'),
  body: online ? t('captures.slow.body') : t('captures.slow.offline'),
  /** Shown from the second attempt on (`captures.attempt_count`). */
  attempt: attempt > 1 ? t('captures.slow.attempt', { count: attempt }) : undefined,
});

/**
 * The fixed texts of the transcript view (E2 F2.1 Behaviors 8a and 10, T2.1-09). `retentionDays` is the workspace's
 * `audio_days`, for the note shown once `audio_deleted_at` is set.
 */
export const transcriptLabels = (
  { t }: Pick<I18n, 't'>,
  { retentionDays }: { retentionDays: number },
) => ({
  title: t('captures.transcript.title'),
  showRaw: t('captures.transcript.show_raw'),
  showClean: t('captures.transcript.show_clean'),
  /** With `timing='none'` the player starts at 0:00. */
  noTiming: t('captures.transcript.no_timing'),
  /** Also the reason that re-transcribe is disabled. */
  audioDeleted: t('captures.transcript.audio_deleted', { days: retentionDays }),
  retranscribe: t('captures.transcript.retranscribe'),
  lowConfidence: t('captures.transcript.low_confidence'),
  play: t('captures.transcript.play'),
  pause: t('captures.transcript.pause'),
  localAudio: t('captures.transcript.local_audio'),
  pending: t('captures.transcript.pending'),
  empty: t('captures.transcript.empty'),
});
