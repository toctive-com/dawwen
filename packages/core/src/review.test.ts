// SPDX-License-Identifier: AGPL-3.0-only
// The device checks the same shapes as the database (review.ts of packages/db, tested in review.integration.test.ts).
import { describe, expect, test } from 'vitest';
import {
  captureRequestKindSchema,
  extractionDecisionSchema,
  reviewDecisionSchema,
} from './enums.js';
import { captureRequestStageHolds, REVIEW_OPTION_ID_MAX, reviewDecisionHolds } from './review.js';
import { DEVICE_ROWS } from './sync/rows.js';

const TENANT = '0190a1b2-0000-7000-8000-000000000001';
const [ITEM, CAPTURE, USER, COMMAND, ROW] = [
  '0190a1b2-0000-7000-8000-000000000002',
  '0190a1b2-0000-7000-8000-000000000003',
  '0190a1b2-0000-7000-8000-000000000004',
  '0190a1b2-0000-7000-8000-000000000005',
  '0190a1b2-0000-7000-8000-000000000006',
];
const stamps = {
  id: ROW,
  tenant_id: TENANT,
  user_id: USER,
  command_id: COMMAND,
  created_at: '2026-12-29T10:00:00.000Z',
  updated_at: '2026-12-29T10:00:00.000Z',
} as const;

const review = (fields: Record<string, unknown>) =>
  DEVICE_ROWS.extraction_reviews.safeParse({ ...stamps, extraction_item_id: ITEM, ...fields });
const request = (fields: Record<string, unknown>) =>
  DEVICE_ROWS.capture_requests.safeParse({ ...stamps, capture_id: CAPTURE, ...fields });

test('[F2.9] the decision of an extracted item has accepted, and the review decisions are the four of §3.4', () => {
  expect(extractionDecisionSchema.options).toEqual([
    'auto_filed',
    'needs_confirmation',
    'accepted',
    'rejected',
    'merged',
  ]);
  expect(reviewDecisionSchema.options).toEqual(['accept', 'reject', 'edit', 'answer']);
});

test('[F2.9-AC6] a review written offline gets the defaults of the database', () => {
  expect(review({ decision: 'accept' }).data).toMatchObject({
    edited_payload: null,
    option_id: null,
    status: 'applied',
    in_window: true,
  });
  expect(request({ kind: 'needs_review' }).data).toMatchObject({
    from_stage: null,
    status: 'queued',
    in_window: true,
  });
});

describe('[F2.9] only an edit has a payload and only an answer an option', () => {
  test.each([
    [{ decision: 'accept' }, true],
    [{ decision: 'reject' }, true],
    [{ decision: 'edit', edited_payload: { title: 'كلم المورد' } }, true],
    [{ decision: 'answer', option_id: 'person:new' }, true],
    [{ decision: 'edit' }, false],
    [{ decision: 'accept', edited_payload: { title: 'x' } }, false],
    [{ decision: 'answer' }, false],
    [{ decision: 'reject', option_id: 'a' }, false],
    [{ decision: 'answer', option_id: 'x'.repeat(REVIEW_OPTION_ID_MAX + 1) }, false],
    [{ decision: 'answer', option_id: '' }, false],
  ])('%j → %s', (fields, valid) => {
    expect(review(fields).success).toBe(valid);
  });

  test('the rule alone, as the server applies it', () => {
    expect(reviewDecisionHolds({ decision: 'edit', edited_payload: {}, option_id: null })).toBe(
      true,
    );
    expect(reviewDecisionHolds({ decision: 'answer', edited_payload: {}, option_id: 'a' })).toBe(
      false,
    );
  });
});

describe('[§3.4] a capture request names a stage when it reprocesses, may when it retries, and never otherwise', () => {
  const expected = {
    reprocess: [false, true],
    retry: [true, true],
    needs_review: [true, false],
    audio_missing: [true, false],
  } as const;
  test.each(captureRequestKindSchema.options)('%s', (kind) => {
    const [without, withStage] = expected[kind];
    expect(captureRequestStageHolds(kind, null)).toBe(without);
    expect(captureRequestStageHolds(kind, 'stt')).toBe(withStage);
    expect(request({ kind }).success).toBe(without);
    expect(request({ kind, from_stage: 'stt' }).success).toBe(withStage);
  });

  test('a stage is a lowercase name', () => {
    expect(request({ kind: 'reprocess', from_stage: 'extract' }).success).toBe(true);
    expect(request({ kind: 'reprocess', from_stage: 'Re Transcribe' }).success).toBe(false);
  });

  test('a device never sets more than the columns of the table', () => {
    expect(request({ kind: 'needs_review', processing_state: 'filed' }).success).toBe(false);
  });
});
