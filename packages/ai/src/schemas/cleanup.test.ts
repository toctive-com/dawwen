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
        clean: { type: 'string' },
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
    // The non-empty rule travels as a hint (Anthropic refuses `minLength`); zod still enforces it.
    expect(JSON.stringify(json)).not.toContain('minLength');
    expect(JSON.stringify(json)).toContain('length at least 1');
  });

  test('carries strings only, never offsets', () => {
    const json = JSON.stringify(strictSchema(cleanupResultSchema));
    expect(json).not.toMatch(/"(?:start|end|offset)[a-z_]*"/i);
    expect(json).not.toContain('"integer"');
    expect(json).not.toContain('"number"');
  });

  test('refuses an answer that empties the note', () => {
    const result = cleanupResultSchema.safeParse({
      clean: '',
      franco_spans: [],
      replacements: [{ raw: 'هكلم حسن بكرة', clean: '', kind: 'filler' }],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path }) => path.join('.'))).toEqual(['clean']);
  });

  test('lets only fillers and self-corrections remove words', () => {
    for (const kind of ['filler', 'self_correction'] as const) {
      const replacements = [{ raw: 'يعني', clean: '', kind }];
      expect(cleanupResultSchema.safeParse({ ...answer, replacements }).success, kind).toBe(true);
    }
    const result = cleanupResultSchema.safeParse({
      ...answer,
      replacements: [{ raw: 'مش', clean: '', kind: 'spelling' }],
    });
    expect(result.error?.issues[0]).toMatchObject({
      path: ['replacements', 0, 'clean'],
      message: 'only a filler or a self-correction may remove words',
    });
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
      { clean: '' },
      { replacements: [{ raw: 'بكره', clean: '', kind: 'spelling' }] },
      { replacements: [{ raw: 'الميتنج', clean: '', kind: 'glossary' }] },
      { replacements: [{ raw: '7assan', clean: '', kind: 'franco' }] },
    ]) {
      expect(
        cleanupResultSchema.safeParse({ ...answer, ...wrong }).success,
        JSON.stringify(wrong).slice(0, 60),
      ).toBe(false);
    }
  });
});
