// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { MEDIA_REJECTED } from '../media/spool.js';
import {
  CAPTURE_FAILURE_CODES,
  CAPTURE_FAILURES,
  CAPTURE_PROCESSING_STATES,
  captureFailureAction,
  isCaptureFailureCode,
  isCaptureProcessing,
} from './processing.js';

test('the processing states are those of 02 §2.5, in pipeline order', () => {
  expect(CAPTURE_PROCESSING_STATES).toEqual([
    'pending',
    'normalizing',
    'transcribing',
    'cleaning',
    'extracting',
    'routing',
    'filed',
    'needs_review',
    'failed',
  ]);
  expect(CAPTURE_PROCESSING_STATES.filter(isCaptureProcessing)).toEqual(
    CAPTURE_PROCESSING_STATES.slice(0, 6),
  );
});

test('the failure codes include every code that the specs name for captures.failure_code', () => {
  for (const code of [
    'E_EMPTY_AUDIO',
    'E_STT_FAILED',
    'E_NO_ZDR_PROVIDER',
    MEDIA_REJECTED,
    'E_AUDIO_MISSING',
  ]) {
    expect(CAPTURE_FAILURE_CODES).toContain(code);
  }
  for (const code of CAPTURE_FAILURE_CODES) expect(code).toMatch(/^E_[A-Z0-9_]+$/);
});

test('[F2.1-AC3] an empty recording goes to review; a refused or unsent one fails with Retry', () => {
  expect(CAPTURE_FAILURES.E_EMPTY_AUDIO.state).toBe('needs_review');
  // D-027: never needs_review, and the audio is kept for Retry.
  expect(CAPTURE_FAILURES.E_NO_ZDR_PROVIDER).toEqual({ state: 'failed', action: 'retry' });
  expect(CAPTURE_FAILURES[MEDIA_REJECTED]).toEqual({ state: 'failed', action: 'retry' });
  // With no audio left there is nothing to retry.
  expect(CAPTURE_FAILURES.E_AUDIO_MISSING.action).toBe('record_again');
});

test('isCaptureFailureCode accepts only the enum', () => {
  expect(isCaptureFailureCode('E_STT_FAILED')).toBe(true);
  for (const value of ['E_CHUNK_FAILED', 'E_AI_TIMEOUT', 'toString', '', null, 3]) {
    expect(isCaptureFailureCode(value)).toBe(false);
  }
});

test('the action of a code, and Retry for a missing or unknown one', () => {
  expect(captureFailureAction('E_EMPTY_AUDIO')).toBe('record_again');
  expect(captureFailureAction('E_STT_PARTIAL')).toBe('retry');
  for (const code of [null, undefined, '', 'E_FROM_THE_FUTURE', 'constructor']) {
    expect(captureFailureAction(code)).toBe('retry');
  }
});
