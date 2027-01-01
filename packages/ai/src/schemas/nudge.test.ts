// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { countUnions, MAX_UNIONS, strictSchema } from '../client/schema.js';
import {
  NUDGE_MAX_CHARS,
  NUDGE_MAX_CTA,
  NUDGE_MAX_TITLE,
  nudgeComposeResultSchema,
} from './nudge.js';

describe('nudgeComposeResultSchema', () => {
  test('passes the strict-mode rules of every provider in the chain', () => {
    const json = strictSchema(nudgeComposeResultSchema);
    expect(countUnions(json)).toBeLessThanOrEqual(MAX_UNIONS);
    expect(json).toMatchObject({
      required: ['title', 'body', 'cta'],
      additionalProperties: false,
    });
  });

  test('accepts a short nudge and rejects empty or long parts', () => {
    const answer = { title: 'آخر موعد قرّب', body: 'عرض السعر آخر موعده بكرة.', cta: 'فتح المهمة' };
    expect(nudgeComposeResultSchema.safeParse(answer).success).toBe(true);
    for (const wrong of [
      { title: '' },
      { title: 'x'.repeat(NUDGE_MAX_TITLE + 1) },
      { body: '' },
      { body: 'x'.repeat(NUDGE_MAX_CHARS + 1) },
      { cta: 'x'.repeat(NUDGE_MAX_CTA + 1) },
      { cta: undefined },
    ]) {
      expect(nudgeComposeResultSchema.safeParse({ ...answer, ...wrong }).success).toBe(false);
    }
  });
});
