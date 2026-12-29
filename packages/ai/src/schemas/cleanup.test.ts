// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { countUnions, MAX_UNIONS, strictSchema } from '../client/schema.js';
import { CLEANUP_MAX_REPLACEMENTS, cleanupResultSchema } from './cleanup.js';

const answer = {
  clean: 'بعد بكرة هكلم حسن عن الـ meeting.',
  franco_spans: [{ franco: '7assan', arabic: 'حسن' }],
  replacements: [{ raw: 'بكرة… لا بعد بكرة', clean: 'بعد بكرة', kind: 'self_correction' }],
};

describe('cleanupResultSchema', () => {
  test('passes the strict-mode rules of every provider in the chain', () => {
    const json = strictSchema(cleanupResultSchema);
    expect(countUnions(json)).toBeLessThanOrEqual(MAX_UNIONS);
    expect(json).toMatchObject({
      required: ['clean', 'franco_spans', 'replacements'],
      additionalProperties: false,
      properties: {
        replacements: {
          items: {
            required: ['raw', 'clean', 'kind'],
            additionalProperties: false,
            properties: {
              kind: { enum: ['self_correction', 'glossary', 'spelling', 'filler', 'franco'] },
            },
          },
        },
        franco_spans: { items: { required: ['franco', 'arabic'], additionalProperties: false } },
      },
    });
  });

  test('carries strings only, never offsets', () => {
    const json = JSON.stringify(strictSchema(cleanupResultSchema));
    expect(json).not.toMatch(/"(?:start|end|offset)[a-z_]*"/i);
    expect(json).not.toContain('"integer"');
    expect(json).not.toContain('"number"');
  });

  test('accepts an answer with no changes and one with a removed filler', () => {
    expect(
      cleanupResultSchema.safeParse({ clean: 'حسن', franco_spans: [], replacements: [] }).success,
    ).toBe(true);
    expect(
      cleanupResultSchema.safeParse({
        ...answer,
        replacements: [{ raw: 'يعني', clean: '', kind: 'filler' }],
      }).success,
    ).toBe(true);
  });

  test('rejects offsets, unknown kinds, empty raw strings and runaway lists', () => {
    expect(cleanupResultSchema.safeParse(answer).success).toBe(true);
    for (const wrong of [
      { replacements: [{ raw: 'بكره', clean: 'بكرة', kind: 'punctuation' }] },
      { replacements: [{ raw: '', clean: 'بكرة', kind: 'spelling' }] },
      { replacements: [{ raw: 'بكره', clean: 'بكرة' }] },
      { franco_spans: [{ franco: '7assan', arabic: '' }] },
      { franco_spans: [{ start: 0, end: 6 }] },
      {
        replacements: Array.from({ length: CLEANUP_MAX_REPLACEMENTS + 1 }, () => ({
          raw: 'يعني',
          clean: '',
          kind: 'filler',
        })),
      },
      { clean: undefined },
    ]) {
      expect(
        cleanupResultSchema.safeParse({ ...answer, ...wrong }).success,
        JSON.stringify(wrong).slice(0, 60),
      ).toBe(false);
    }
  });
});
