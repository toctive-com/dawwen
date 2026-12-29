// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { countUnions, strictSchema } from '../client/schema.js';
import { MAX_TRANSCRIPT_CHARS, sttTranscriptSchema } from './stt.js';

describe('sttTranscriptSchema', () => {
  test('is {text} only and passes the strict-mode rules of every provider in the chain', () => {
    const json = strictSchema(sttTranscriptSchema);
    expect(countUnions(json)).toBe(0);
    expect(json).toMatchObject({
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    });
    expect(Object.keys((json as { properties: object }).properties)).toEqual(['text']);
  });

  test('accepts an empty transcript and rejects a missing or runaway text', () => {
    expect(sttTranscriptSchema.safeParse({ text: '' }).success).toBe(true);
    expect(
      sttTranscriptSchema.safeParse({ text: 'x'.repeat(MAX_TRANSCRIPT_CHARS + 1) }).success,
    ).toBe(false);
    expect(sttTranscriptSchema.safeParse({}).success).toBe(false);
  });
});
