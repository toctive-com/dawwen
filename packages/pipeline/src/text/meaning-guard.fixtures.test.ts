// SPDX-License-Identifier: AGPL-3.0-only
// Replays the recorded `text.cleanup` v1 answers (packages/ai/prompts/text.cleanup/fixtures) through the meaning guard:
// each case says what the guard must decide (`guard`) and which protected words a rejected answer lost (`lost`). No
// model is called. The schema-refused cases never reach the guard.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanupResultSchema, PROMPTS_DIR } from '@dawwen/ai';
import type { VocabularyTerm } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { CLEANUP_PROMPT_VERSION } from '../context/text-cleanup.js';
import { meaningGuard } from './meaning-guard.js';

interface Fixture {
  id: string;
  glossary: string;
  raw: string;
  response: { content: string };
  expect: { guard: 'accept' | 'reject' | 'either'; lost?: string[] } | { schema: 'reject' };
}
interface Recording {
  glossaries: Record<string, VocabularyTerm[]>;
  cases: Fixture[];
}

const file = join(PROMPTS_DIR, 'text.cleanup', 'fixtures', `v${CLEANUP_PROMPT_VERSION}.json`);
const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording;
const answered = recording.cases.flatMap((fixture) =>
  'schema' in fixture.expect ? [] : [{ ...fixture, expect: fixture.expect }],
);

/** The tenant's people in these synthetic notes. */
const names = [
  { name: 'حسن', aliases: ['7assan', 'Hassan'] },
  { name: 'حسين', aliases: ['7ussein'] },
];

describe('meaning guard on the recorded text.cleanup v1 answers', () => {
  test('there are accepted and rejected cases to replay', () => {
    const guards = answered.map(({ expect: { guard } }) => guard);
    expect(guards.filter((guard) => guard === 'accept').length).toBeGreaterThanOrEqual(15);
    expect(guards.filter((guard) => guard === 'reject').length).toBeGreaterThanOrEqual(5);
  });

  test.each(answered)('$id', ({ raw, glossary, response, expect: expected }) => {
    const answer = cleanupResultSchema.parse(JSON.parse(response.content));
    const verdict = meaningGuard({
      raw,
      clean: answer.clean,
      replacements: answer.replacements,
      vocabulary: recording.glossaries[glossary] ?? [],
      names,
    });
    if (expected.guard !== 'either') {
      expect(verdict.losses, JSON.stringify(verdict.losses)).toHaveLength(
        expected.guard === 'accept' ? 0 : verdict.losses.length || 1,
      );
      expect(verdict.accepted).toBe(expected.guard === 'accept');
    }
    const lost = verdict.losses.map(({ token }) => token);
    for (const word of expected.lost ?? []) expect(lost).toContain(word);
  });
});
