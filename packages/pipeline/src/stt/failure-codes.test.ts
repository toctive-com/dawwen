// SPDX-License-Identifier: AGPL-3.0-only
// Every `captures.failure_code` that the pipeline writes is in the core enum, which packages/i18n checks has a title,
// an explanation and an action in Arabic and English (`captures.test.ts` there). A code outside the enum would reach
// the app without a text.
import { CAPTURE_FAILURES, isCaptureFailureCode, MEDIA_REJECTED } from '@dawwen/core';
import { expect, test } from 'vitest';
import { CHUNK_FAILED } from './resume.js';
import { EMPTY_AUDIO } from './vad.js';

test('[F2.1-AC3] the codes the pipeline writes to captures.failure_code are in the core enum', () => {
  for (const code of [EMPTY_AUDIO, MEDIA_REJECTED]) expect(isCaptureFailureCode(code)).toBe(true);
  expect(CAPTURE_FAILURES[EMPTY_AUDIO].state).toBe('needs_review');
});

test('a chunk code stays in the chunk manifest and is never a capture code', () => {
  expect(isCaptureFailureCode(CHUNK_FAILED)).toBe(false);
});
