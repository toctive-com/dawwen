// SPDX-License-Identifier: AGPL-3.0-only
// Replays the answers of `text.cleanup` v1 (packages/ai/prompts/text.cleanup/fixtures) through the real client, with no
// network: the prompt renders, the answer passes the schema, and every string of a good answer can be found in the raw
// and clean texts, which is what the aligner of T2.2-04 needs. The `guard` and `lost` fields are the expected decisions
// of the meaning guard (T2.2-05), which replays the same cases.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type CleanupKind,
  type CleanupResult,
  cleanupResultSchema,
  createAiClient,
  PROMPTS_DIR,
  readSnapshot,
  resolveTask,
} from '@dawwen/ai';
import type { VocabularyTerm } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import type { Provenance } from './delimit.js';
import { CLEANUP_PROMPT_VERSION, type CleanupInput, renderCleanupRequest } from './text-cleanup.js';

interface Fixture {
  id: string;
  covers: string[];
  source: CleanupInput['source'];
  provenance: Provenance;
  glossary: string;
  raw: string;
  note?: string;
  response: { model: string; content: string };
  expect: Expectation | { schema: 'reject' };
}
interface Expectation {
  /** What the meaning guard must decide; `either` when the case is about something else. */
  guard: 'accept' | 'reject' | 'either';
  /** Text that must be in `clean`. */
  keep: string[];
  /** Words or phrases that must not be in `clean`. */
  absent: string[];
  /** Protected words of the raw text that a rejected answer lost. */
  lost?: string[];
  /** `replacements[].raw` strings that are not in the raw text (the aligner drops them). */
  unlocated?: string[];
}
interface Recording {
  task: string;
  prompt_version: string;
  synthetic: boolean;
  source: string;
  glossaries: Record<string, VocabularyTerm[]>;
  cases: Fixture[];
}

const file = join(PROMPTS_DIR, 'text.cleanup', 'fixtures', `v${CLEANUP_PROMPT_VERSION}.json`);
const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording;
const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const task = resolveTask('text.cleanup', {}, { catalog, now: new Date('2026-12-29') }).task;
const tenantId = '00000000-0000-4000-8000-000000000001';
/** Cases whose answer the schema must refuse, and cases with an answer that passes it. */
const refused = recording.cases.filter(({ expect: expected }) => 'schema' in expected);
const answered = recording.cases.flatMap((fixture) =>
  'schema' in fixture.expect ? [] : [{ ...fixture, expect: fixture.expect }],
);

/** Words of a text, without punctuation. */
const words = (text: string) => text.split(/[\s،؛؟.,!:]+/u).filter(Boolean);
/** Whether the words of `phrase` occur one after the other in `text`. */
function hasPhrase(text: string, phrase: string): boolean {
  const haystack = words(text);
  const needle = words(phrase);
  return haystack.some((_, start) =>
    needle.every((word, index) => haystack[start + index] === word),
  );
}
const urls = (text: string) => text.match(/https?:\/\/\S+?(?=[\s،,.]*(?:\s|$))/g) ?? [];

/** The kinds prompt v1 asks for: Franco goes in `franco_spans`. */
const PROMPT_KINDS: readonly CleanupKind[] = ['self_correction', 'glossary', 'spelling', 'filler'];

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
            usage: { prompt_tokens: 1100, completion_tokens: 120, cost: 0.0004 },
          }),
          { headers: { 'x-generation-id': 'gen-1' } },
        ),
      );
    },
  });
  return { client, bodies };
}

describe('text.cleanup v1 recorded fixtures', () => {
  test('are for this task and prompt version, and say they are synthetic', () => {
    expect(recording).toMatchObject({
      task: 'text.cleanup',
      prompt_version: task.promptVersion,
    });
    expect(recording.synthetic).toBe(true);
  });

  test('cover the F2.2 acceptance criteria, every kind of change and the guard rejections', () => {
    const covered = new Set(recording.cases.flatMap(({ covers }) => covers));
    for (const kind of [
      'ac1',
      'ac2',
      'ac3',
      'ac6',
      'ac9',
      'filler',
      'self-correction',
      'spelling',
      'glossary',
      'franco',
      'franco-digit-free',
      'english',
      'alphanumeric',
      'negation',
      'number',
      'time',
      'name',
      'dialect',
      'link',
      'typed',
      'external',
      'injection',
      'no-change',
      'unlocated',
      'schema-reject',
      'guard-reject',
    ]) {
      expect(covered, kind).toContain(kind);
    }
    expect(new Set(recording.cases.map(({ id }) => id)).size).toBe(recording.cases.length);
    const guards = answered.map(({ expect: { guard } }) => guard);
    expect(guards.filter((guard) => guard === 'reject').length).toBeGreaterThanOrEqual(5);
    for (const { glossary } of recording.cases)
      expect(recording.glossaries).toHaveProperty(glossary);
  });

  test.each(refused)('$id: the schema refuses the answer', ({ response }) => {
    expect(cleanupResultSchema.safeParse(JSON.parse(response.content)).success).toBe(false);
  });

  test.each(answered)('$id', async (fixture) => {
    const request = renderCleanupRequest(
      {
        raw: fixture.raw,
        source: fixture.source,
        provenance: fixture.provenance,
        vocabulary: recording.glossaries[fixture.glossary] ?? [],
      },
      { random: () => 'f00d' },
    );
    const tag = fixture.provenance === 'self' ? 'transcript' : 'external_content';
    expect(request.messages[1]?.content).toBe(
      `<${tag} id="f00d" source="${fixture.source}">\n${fixture.raw}\n</${tag} id="f00d">`,
    );

    const { client, bodies } = replay(fixture.response.content, fixture.response.model);
    const answer = await client.chat({
      task,
      tenantId,
      messages: request.messages,
      thirdParty: request.thirdParty,
      output: { name: 'cleanup', schema: cleanupResultSchema },
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.messages).toEqual(request.messages);
    if (request.thirdParty) expect(bodies[0]?.provider?.zdr).toBe(true);

    const { clean, franco_spans: spans, replacements }: CleanupResult = answer.output;
    const { raw } = fixture;
    const unlocated = fixture.expect.unlocated ?? [];

    // Strings only, each one findable in its text, except the ones the case says are not.
    for (const span of spans) {
      expect(raw, span.franco).toContain(span.franco);
      expect(clean, span.arabic).toContain(span.arabic);
    }
    for (const replacement of replacements) {
      expect(PROMPT_KINDS).toContain(replacement.kind);
      if (unlocated.includes(replacement.raw)) continue;
      expect(raw, replacement.raw).toContain(replacement.raw);
      if (replacement.clean !== '') expect(clean, replacement.clean).toContain(replacement.clean);
    }
    for (const missing of unlocated) {
      expect(replacements.map(({ raw: text }) => text)).toContain(missing);
      expect(raw).not.toContain(missing);
    }

    // Typed text keeps its fillers and self-corrections (F2.2 Behavior 5).
    if (fixture.source === 'typed') {
      expect(
        replacements.filter(({ kind }) => kind === 'filler' || kind === 'self_correction'),
      ).toEqual([]);
    }
    // No link that the raw text does not have (03-ai §7.3 rule 6).
    for (const url of urls(clean)) expect(urls(raw)).toContain(url);

    for (const text of fixture.expect.keep) expect(clean, text).toContain(text);
    for (const text of fixture.expect.absent) expect(hasPhrase(clean, text), text).toBe(false);
    const lost = fixture.expect.lost ?? [];
    if (fixture.expect.guard === 'reject') expect(lost.length).toBeGreaterThan(0);
    else expect(lost).toEqual([]);
    for (const text of lost) {
      expect(hasPhrase(raw, text), text).toBe(true);
      expect(hasPhrase(clean, text), text).toBe(false);
    }
  });
});
