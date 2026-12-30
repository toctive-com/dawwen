// SPDX-License-Identifier: AGPL-3.0-only
// The server-owned processing columns of `captures` (02 §2.5): `processing_state` and the `failure_code` enum. The app
// shows both in the processing timeline and on a failed capture (E2 F2.1 Behaviors 1–2, 4a, 10; E1 F1.2), with the
// texts of packages/i18n `captures`; a code here without its texts does not compile there.
import { MEDIA_REJECTED } from '../media/spool.js';

/** In order: a capture moves forward through the stages and ends in one of the last three states. */
export const CAPTURE_PROCESSING_STATES = [
  'pending',
  'normalizing',
  'transcribing',
  'cleaning',
  'extracting',
  'routing',
  'filed',
  'needs_review',
  'failed',
] as const;
export type CaptureProcessingState = (typeof CAPTURE_PROCESSING_STATES)[number];

/** The states in which the pipeline is still working on the capture. */
export const isCaptureProcessing = (state: CaptureProcessingState): boolean =>
  state !== 'filed' && state !== 'needs_review' && state !== 'failed';

/** What the owner can do about a capture that ended with a failure code. */
export type CaptureFailureAction = 'retry' | 'record_again';

interface CaptureFailure {
  /** The state the capture ends in with this code (03-ai §2: `needs_review` only for a run that produced something). */
  state: 'failed' | 'needs_review';
  action: CaptureFailureAction;
}

/**
 * Every `captures.failure_code`. Other `E_…` codes (a chunk's provider error, an `E_AI_…` code) stay inside the stage
 * and never reach the column; a stage that fails for good without a code of its own here writes `E_STT_FAILED` or
 * leaves the code empty, and the app then shows the general text of 02 §6.4.
 */
export const CAPTURE_FAILURES = {
  /** VAD found under 0.5 s of speech (E2 F2.1 Behavior 2, AC 3). Nothing is extracted. */
  E_EMPTY_AUDIO: { state: 'needs_review', action: 'record_again' },
  /**
   * Some chunks failed for good, the others were transcribed (E2 F2.1 edge case "Chunk 3 of 5 fails permanently"): the
   * partial transcript goes to review, and Retry runs the failed chunks only.
   */
  E_STT_PARTIAL: { state: 'needs_review', action: 'retry' },
  /** The whole STT chain failed: unsupported audio, a refusal, or every adapter exhausted (03-ai §2, 02 §6.4). */
  E_STT_FAILED: { state: 'failed', action: 'retry' },
  /** Third-party audio and no zero-data-retention entry in the chain (D-027). The content was not sent. */
  E_NO_ZDR_PROVIDER: { state: 'failed', action: 'retry' },
  /** The sandbox refused the file (02 §8.1.2). The original stays. */
  [MEDIA_REJECTED]: { state: 'failed', action: 'retry' },
  /** The device lost the file before it uploaded (`capture.reportAudioMissing`, E1 F1.2 AC 7). */
  E_AUDIO_MISSING: { state: 'failed', action: 'record_again' },
} as const satisfies Record<`E_${string}`, CaptureFailure>;

export type CaptureFailureCode = keyof typeof CAPTURE_FAILURES;

export const CAPTURE_FAILURE_CODES = Object.keys(CAPTURE_FAILURES) as CaptureFailureCode[];

export const isCaptureFailureCode = (value: unknown): value is CaptureFailureCode =>
  typeof value === 'string' && Object.hasOwn(CAPTURE_FAILURES, value);

/**
 * The button that a capture with this `failure_code` offers. No code, or one that a newer server sent, gets Retry: the
 * audio of a failed capture is kept (02 §6.4), so trying again is always safe.
 */
export const captureFailureAction = (code: string | null | undefined): CaptureFailureAction =>
  isCaptureFailureCode(code) ? CAPTURE_FAILURES[code].action : 'retry';
