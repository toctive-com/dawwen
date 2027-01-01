// SPDX-License-Identifier: AGPL-3.0-only
// The shape of the predictor's cue words (E3 F3.2 Behavior 5a). What they predict is the table test of
// packages/pipeline/src/agent, which binds them to the predictor of core.
import { describe, expect, test } from 'vitest';
import { AGENT_CUES } from './agent-cues.js';

/** Lists compared word by word: a form of several words would never match there. */
const SINGLE_WORD_LISTS = [
  'negation',
  'leadingFillers',
  'quantifierFillers',
  'collectiveWords',
] as const;

describe('AGENT_CUES', () => {
  test('every list has forms, and no list repeats one', () => {
    for (const [name, forms] of Object.entries(AGENT_CUES) as [string, readonly string[]][]) {
      expect(forms.length, name).toBeGreaterThan(0);
      expect(new Set(forms).size, name).toBe(forms.length);
    }
  });

  test('word-by-word lists hold single words', () => {
    for (const name of SINGLE_WORD_LISTS) {
      for (const form of AGENT_CUES[name]) expect(form, name).not.toMatch(/\s/u);
    }
  });

  test('each of the three scripts is covered for quantifiers, planning and external verbs', () => {
    for (const name of ['bulkQuantifiers', 'planningVerbs', 'externalVerbs'] as const) {
      const forms = AGENT_CUES[name];
      expect(
        forms.some((form) => /\p{Script=Arabic}/u.test(form)),
        `${name} ar`,
      ).toBe(true);
      expect(
        forms.some((form) => /^[a-z -]+$/u.test(form)),
        `${name} en`,
      ).toBe(true);
      expect(
        forms.some((form) => /[0-9]/u.test(form) || /^(kol|rateb)/u.test(form)),
        `${name} franco`,
      ).toBe(true);
    }
  });

  test('first-person forms never count as a send: «ابعتلي» is "send me"', () => {
    for (const form of ['ابعتلي', 'كلمني', 'بعتلي'])
      expect(AGENT_CUES.externalVerbs).not.toContain(form);
  });
});
