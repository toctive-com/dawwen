// SPDX-License-Identifier: AGPL-3.0-only
// Replays the hand-written answers of `nudge.compose` (packages/ai/prompts/nudge.compose/fixtures) through the real
// client, with no network: the prompt renders, the answer passes the schema, the validators keep or reject it, and what
// is sent is bidi-isolated.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAiClient, PROMPTS_DIR, readSnapshot, resolveTask } from '@dawwen/ai';
import { stripBidiControls } from '@dawwen/i18n';
import { describe, expect, test } from 'vitest';
import {
  composeNudge,
  type NudgeComposeInput,
  NUDGE_PROMPT_VERSION,
  type NudgeFallback,
  renderNudgeTemplate,
} from './compose.js';

const [FSI, PDI] = ['\u2068', '\u2069'];

interface Fixture {
  id: string;
  covers: string[];
  input: NudgeComposeInput;
  response: { model: string; content: string };
  expect: { source: 'model' | 'template'; fallback?: NudgeFallback; isolated?: string[] };
}
interface Recording {
  task: string;
  prompt_version: string;
  synthetic: boolean;
  source: string;
  cases: Fixture[];
}

const file = join(PROMPTS_DIR, 'nudge.compose', 'fixtures', `v${NUDGE_PROMPT_VERSION}.json`);
const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording;
const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const task = resolveTask('nudge.compose', {}, { catalog, now: new Date('2027-01-01') }).task;
const tenantId = '00000000-0000-4000-8000-000000000001';

/** A client whose only "provider" answers with the recorded content, on `models` (the snapshot by default). */
function replay(content: string, model: string, models: typeof catalog = catalog) {
  const bodies: { messages: { role: string; content: string }[]; provider?: { zdr?: boolean } }[] =
    [];
  const client = createAiClient({
    apiKey: 'test-key',
    catalog: () => models,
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
            usage: { prompt_tokens: 700, completion_tokens: 60, cost: 0.0008 },
          }),
          { headers: { 'x-generation-id': 'gen-1' } },
        ),
      );
    },
  });
  return { client, bodies };
}

describe(`nudge.compose v${NUDGE_PROMPT_VERSION} recorded fixtures`, () => {
  test('are for this task and prompt version, and say they are synthetic', () => {
    expect(recording).toMatchObject({ task: 'nudge.compose', prompt_version: task.promptVersion });
    expect(recording.synthetic).toBe(true);
    expect(new Set(recording.cases.map(({ id }) => id)).size).toBe(recording.cases.length);
  });

  test('cover every kind, both languages, gender, bidi, external text, injection, grounding and length', () => {
    const covered = new Set(recording.cases.flatMap(({ covers }) => covers));
    for (const kind of [
      'deadline_risk',
      'review_inbox',
      'postponement',
      'carried',
      'egyptian',
      'english',
      'gendered',
      'neutral',
      'mixed-language',
      'bidi',
      'external',
      'injection',
      'grounding',
      'length',
    ]) {
      expect(covered, kind).toContain(kind);
    }
  });

  test.each(recording.cases)('$id', async (fixture) => {
    const { client, bodies } = replay(fixture.response.content, fixture.response.model);
    const nudge = await composeNudge(fixture.input, {
      client,
      task,
      budget: 'ok',
      tenantId,
      delimit: { random: () => 'f00d' },
    });
    expect(bodies).toHaveLength(1);
    const [system, user] = bodies[0]?.messages.map(({ content }) => content) ?? [];
    // The item reaches the model only inside its block; someone else's only on a route that keeps nothing.
    if (fixture.input.item) {
      expect(system).not.toContain(fixture.input.item.title);
      expect(user).toContain(fixture.input.item.title);
    }
    const external = fixture.input.item !== null && fixture.input.item.provenance !== 'self';
    expect(user?.startsWith('<external_content ')).toBe(external);
    if (external) expect(bodies[0]?.provider?.zdr).toBe(true);

    expect(nudge.source).toBe(fixture.expect.source);
    if (nudge.source === 'template') {
      expect(nudge.fallback).toBe(fixture.expect.fallback);
      expect(nudge).toMatchObject(renderNudgeTemplate(fixture.input));
    } else {
      const answer = JSON.parse(fixture.response.content) as Record<string, string>;
      expect(stripBidiControls(nudge.body)).toBe(answer.body);
      expect(nudge.model).toBe(fixture.response.model);
    }
    for (const run of fixture.expect.isolated ?? []) {
      expect(nudge.title + nudge.body).toContain(`${FSI}${run}${PDI}`);
    }
  });
});

describe('no route that keeps nothing (D-027, 03-ai §7.5)', () => {
  // The same chain, in a catalog where none of its models has a ZDR endpoint.
  const keeping = new Map([...catalog].map(([id, model]) => [id, { ...model, hasZdr: false }]));
  const external = recording.cases.filter(
    ({ input }) => input.trigger.kind === 'postponement' && input.item?.provenance === 'external',
  );

  test('the recording has an external postponement case to run', () => {
    expect(external.length).toBeGreaterThan(0);
  });

  test.each(external)(
    '$id: nothing is sent and the template words it, in the reader’s language',
    async (fixture) => {
      const { client, bodies } = replay(fixture.response.content, fixture.response.model, keeping);
      const nudge = await composeNudge(fixture.input, { client, task, budget: 'ok', tenantId });
      expect(bodies).toHaveLength(0);
      expect(nudge).toEqual({
        ...renderNudgeTemplate(fixture.input),
        source: 'template',
        fallback: 'no_zdr',
      });
    },
  );

  test('the owner’s own title still goes to the chain', async () => {
    const own = recording.cases.find(
      ({ input, expect: wanted }) =>
        input.trigger.kind === 'postponement' &&
        input.item?.provenance === 'self' &&
        wanted.source === 'model',
    );
    if (!own) throw new Error('the recording has no own postponement case the model words');
    const { client, bodies } = replay(own.response.content, own.response.model, keeping);
    const nudge = await composeNudge(own.input, { client, task, budget: 'ok', tenantId });
    expect(bodies).toHaveLength(1);
    expect(nudge.source).toBe('model');
  });
});
