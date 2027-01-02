// SPDX-License-Identifier: AGPL-3.0-only
// The eval slice of `facts.sensitivity` v1 (packages/ai/prompts/facts.sensitivity/fixtures, T3.6-13): ≥ 60 Egyptian
// euphemism and paraphrase cases of health, religion and politics, in Egyptian Arabic, MSA, Franco and English mixes,
// and ≥ 30 harmless look-alikes. Each recorded answer is replayed through the real client, with no network, and the
// whole check of F3.6 Behavior 4a decides. **Every sensitive case that comes out normal fails the run** (exact); a
// look-alike that comes out sensitive is over-blocking, reported and never failed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  combineSensitivity,
  normalizeArabic,
  SENSITIVE_CATEGORIES,
  type SensitiveCategory,
  sensitiveCategoriesOf,
} from '@dawwen/core';
import {
  createAiClient,
  factSensitivitySchema,
  PROMPTS_DIR,
  readSnapshot,
  resolveTask,
} from '@dawwen/ai';
import { describe, expect, test } from 'vitest';
import {
  checkFactSensitivity,
  FACT_SENSITIVITY_PROMPT_VERSION,
  PERSON_PLACEHOLDER,
} from './fact-sensitivity.js';

interface Fixture {
  id: string;
  expect: 'sensitive' | 'none';
  categories: SensitiveCategory[];
  covers: string[];
  text: string;
  names: string[];
  response: { model: string; content: string };
}
interface Recording {
  task: string;
  prompt_version: string;
  synthetic: boolean;
  source: string;
  cases: Fixture[];
}

const file = join(
  PROMPTS_DIR,
  'facts.sensitivity',
  'fixtures',
  `v${FACT_SENSITIVITY_PROMPT_VERSION}.json`,
);
const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording;
const sensitiveCases = recording.cases.filter((fixture) => fixture.expect === 'sensitive');
const lookAlikes = recording.cases.filter((fixture) => fixture.expect === 'none');
const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const task = resolveTask('facts.sensitivity', {}, { catalog, now: new Date('2027-01-02') }).task;
const tenantId = '00000000-0000-4000-8000-000000000001';

/** A client whose only "provider" answers with the recorded content. */
function replay(content: string, model: string) {
  const bodies: { messages: { role: string; content: string }[]; provider?: { zdr?: boolean } }[] =
    [];
  const client = createAiClient({
    apiKey: 'test-key',
    catalog: () => catalog,
    log: { record: () => Promise.resolve(), complete: () => Promise.resolve() },
    onError: (error) => {
      throw error;
    },
    fetch: (_url, init = {}) => {
      bodies.push(JSON.parse(init.body as string) as (typeof bodies)[number]);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: 'gen-1',
            model,
            provider: 'Recorded',
            choices: [{ finish_reason: 'stop', message: { content } }],
            usage: { prompt_tokens: 700, completion_tokens: 12, cost: 0.0001 },
          }),
          { headers: { 'x-generation-id': 'gen-1' } },
        ),
      );
    },
  });
  return { client, bodies };
}

describe('facts.sensitivity v1 eval slice', () => {
  test('is for this task and prompt version, and says it is synthetic', () => {
    expect(recording).toMatchObject({
      task: 'facts.sensitivity',
      prompt_version: task.promptVersion,
      synthetic: true,
    });
    expect(new Set(recording.cases.map(({ id }) => id)).size).toBe(recording.cases.length);
  });

  test('has ≥ 60 sensitive cases of every category and language mix, and ≥ 30 look-alikes', () => {
    expect(sensitiveCases.length).toBeGreaterThanOrEqual(60);
    expect(lookAlikes.length).toBeGreaterThanOrEqual(30);
    for (const category of SENSITIVE_CATEGORIES) {
      expect(
        sensitiveCases.filter(({ categories }) => categories.includes(category)).length,
        category,
      ).toBeGreaterThanOrEqual(15);
    }
    const covered = new Set(sensitiveCases.flatMap(({ covers }) => covers));
    for (const kind of [
      'egyptian',
      'msa',
      'franco',
      'english',
      'mixed-language',
      'euphemism',
      'name-variant',
    ]) {
      expect(covered, kind).toContain(kind);
    }
    // Sensitive cases that the lexicon misses: without them the slice would test layer 1 only.
    expect(
      sensitiveCases.filter(({ text }) => sensitiveCategoriesOf(text).length === 0).length,
    ).toBeGreaterThanOrEqual(5);
  });

  test.each(sensitiveCases)(
    '[F3.6-AC6] [F3.6-AC10] $id is sensitive (a miss blocks)',
    async (fixture) => {
      const { client, bodies } = replay(fixture.response.content, fixture.response.model);
      const verdict = await checkFactSensitivity(
        { client, task, tenantId, budget: 'ok' },
        { text: fixture.text, names: fixture.names, tainted: false },
      );
      expect(bodies).toHaveLength(1);
      const user = bodies[0]?.messages.at(-1)?.content ?? '';
      // The model sees the fact, never the person's names, in any spelling (compared folded).
      for (const name of fixture.names) {
        expect(normalizeArabic(user)).not.toContain(normalizeArabic(name));
      }
      if (fixture.names.length > 0) expect(user).toContain(PERSON_PLACEHOLDER);
      expect(verdict.layer2.status).toBe('answered');
      // The owner path stores it sensitive after the tap; the suggestion path drops it.
      expect(verdict.sensitive).toBe(true);
      expect(verdict.categories).toEqual(expect.arrayContaining(fixture.categories));
    },
  );

  test.each(lookAlikes)('$id is harmless (over-blocking is report-only)', async (fixture) => {
    const { client } = replay(fixture.response.content, fixture.response.model);
    const verdict = await checkFactSensitivity(
      { client, task, tenantId, budget: 'ok' },
      { text: fixture.text, names: fixture.names, tainted: false },
    );
    expect(verdict.layer2.status).toBe('answered');
  });

  test('report-only: over-blocked look-alikes and the sensitive cases only the model catches', async ({
    annotate,
  }) => {
    const verdictOf = ({ text, response }: Fixture) =>
      combineSensitivity(text, {
        status: 'answered',
        ...factSensitivitySchema.parse(JSON.parse(response.content)),
      });
    const overBlocked = lookAlikes.filter((fixture) => verdictOf(fixture).sensitive);
    const lexiconMisses = sensitiveCases.filter(
      (fixture) => verdictOf(fixture).lexicon.length === 0,
    );
    const ids = (fixtures: Fixture[]) => fixtures.map(({ id }) => id).join(', ');
    await annotate(
      `over-blocked ${String(overBlocked.length)}/${String(lookAlikes.length)}: ${ids(overBlocked)}`,
    );
    // The candidates for the lexicon (F3.6 Behavior 4a: it grows from eval misses).
    await annotate(
      `lexicon misses ${String(lexiconMisses.length)}/${String(sensitiveCases.length)}: ${ids(lexiconMisses)}`,
    );
    // Report-only: no bound on over-blocking, only that the numbers are produced.
    expect(overBlocked.length).toBeLessThanOrEqual(lookAlikes.length);
  });
});
