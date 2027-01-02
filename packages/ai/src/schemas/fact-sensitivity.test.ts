// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { countUnions, MAX_UNIONS, strictSchema } from '../client/schema.js';
import { loadPrompt, renderPrompt } from '../prompt/template.js';
import { TASKS } from '../registry/defaults.js';
import { factSensitivitySchema } from './fact-sensitivity.js';

describe('factSensitivitySchema', () => {
  test('passes the strict-mode rules of every provider in the chain', () => {
    const json = strictSchema(factSensitivitySchema);
    expect(countUnions(json)).toBeLessThanOrEqual(MAX_UNIONS);
    expect(json).toMatchObject({
      required: ['sensitivity', 'categories'],
      additionalProperties: false,
    });
  });

  test('accepts the three answers and the three categories only', () => {
    for (const sensitivity of ['none', 'sensitive', 'unsure']) {
      expect(factSensitivitySchema.safeParse({ sensitivity, categories: [] }).success).toBe(true);
    }
    expect(
      factSensitivitySchema.safeParse({
        sensitivity: 'sensitive',
        categories: ['health', 'religion', 'politics'],
      }).success,
    ).toBe(true);
    for (const wrong of [
      { sensitivity: 'maybe', categories: [] },
      { sensitivity: 'sensitive', categories: ['finance'] },
      { sensitivity: 'sensitive' },
    ]) {
      expect(factSensitivitySchema.safeParse(wrong).success).toBe(false);
    }
  });
});

describe('facts.sensitivity (03-ai §1.2, F3.6 Behavior 4a)', () => {
  test('is a cheap structured task without tools, and no model at the cap (fail closed)', () => {
    expect(TASKS['facts.sensitivity']).toMatchObject({
      latency: 'L0',
      requires: ['structured'],
      untrustedInput: true,
      chain: { primary: 'anthropic/claude-haiku-5.5', budgetFallback: 'greedy' },
    });
  });

  test('its prompt v1 loads, has no slots, and asks for the schema', () => {
    const prompt = loadPrompt('facts.sensitivity', '1');
    expect(prompt.slots).toEqual([]);
    expect(prompt.schema).toContain('fact-sensitivity.ts');
    expect(renderPrompt(prompt, {})).toContain('unsure');
  });
});
