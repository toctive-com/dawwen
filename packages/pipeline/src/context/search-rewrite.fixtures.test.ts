// SPDX-License-Identifier: AGPL-3.0-only
// Replays the recorded answers of `search.rewrite` v1 (packages/ai/prompts/search.rewrite/fixtures) through the real
// client, with no network: the prompt renders, the answer passes the schema, the handles map to the right ids and the
// time phrase resolves through F2.4 to the right days.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createAiClient,
  PROMPTS_DIR,
  readSnapshot,
  resolveTask,
  searchRewriteSchema,
} from '@dawwen/ai';
import {
  calendarProvider,
  fromLocal,
  type LocalDate,
  resolveContext,
  umAlQura,
} from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import type { Provenance } from './delimit.js';
import {
  renderSearchRewriteRequest,
  resolveSearchRewrite,
  SEARCH_REWRITE_PROMPT_VERSION,
  type SearchDateRange,
  type SearchPerson,
  type SearchTimeIssue,
  type SearchWorkspace,
} from './search-rewrite.js';

interface Fixture {
  id: string;
  covers: string[];
  provenance: Provenance;
  question: string;
  response: { model: string; content: string };
  expect: {
    queries: string[];
    people: string[];
    workspaces: string[];
    dates: SearchDateRange | null;
    rule?: string;
    calendar_unconfirmed?: string;
    time_issue?: SearchTimeIssue;
    unknown_handles?: string[];
  };
}
interface Recording {
  task: string;
  prompt_version: string;
  synthetic: boolean;
  source: string;
  now: string;
  zone: string;
  people: SearchPerson[];
  workspaces: SearchWorkspace[];
  cases: Fixture[];
}

const file = join(
  PROMPTS_DIR,
  'search.rewrite',
  'fixtures',
  `v${SEARCH_REWRITE_PROMPT_VERSION}.json`,
);
const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording;
const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const task = resolveTask('search.rewrite', {}, { catalog, now: new Date('2027-01-01') }).task;
const tenantId = '00000000-0000-4000-8000-000000000001';

/** Fajr at 04:50 every day: the user-day has rolled over by 10:00. */
const fajr = (date: LocalDate) => {
  const at = fromLocal({ ...date, hour: 4, minute: 50 }, recording.zone).instant;
  return { fajr: at, sunrise: at, dhuhr: at, asr: at, maghrib: at, isha: at };
};
const ctx = resolveContext({
  now: new Date(recording.now),
  zone: recording.zone,
  prayer_times: fajr,
  hijri: umAlQura,
  calendar: calendarProvider(),
});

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
            usage: { prompt_tokens: 900, completion_tokens: 220, cost: 0.0019 },
          }),
          { headers: { 'x-generation-id': 'gen-1' } },
        ),
      );
    },
  });
  return { client, bodies };
}

describe('search.rewrite v1 recorded fixtures', () => {
  test('are for this task and prompt version, and say they are synthetic', () => {
    expect(recording).toMatchObject({ task: 'search.rewrite', prompt_version: task.promptVersion });
    expect(recording.synthetic).toBe(true);
  });

  test('cover Egyptian Arabic, English, Franco, people, workspaces, time words, external and hallucinated handles', () => {
    const covered = new Set(recording.cases.flatMap(({ covers }) => covers));
    for (const kind of [
      'egyptian',
      'english',
      'franco',
      'mixed-language',
      'person',
      'workspace',
      'alias',
      'no-match',
      'no-time',
      'time-day',
      'time-weekday',
      'time-week',
      'time-month',
      'time-hijri',
      'time-range',
      'relation-before',
      'relation-after',
      'relation-by',
      'past',
      'upcoming',
      'ambiguous',
      'time-unsupported',
      'time-invalid',
      'query-cleanup',
      'external',
      'injection',
      'hallucination',
    ]) {
      expect(covered, kind).toContain(kind);
    }
    expect(new Set(recording.cases.map(({ id }) => id)).size).toBe(recording.cases.length);
  });

  test.each(recording.cases)('$id', async (fixture) => {
    const request = renderSearchRewriteRequest(
      {
        question: fixture.question,
        provenance: fixture.provenance,
        now: ctx.now,
        zone: ctx.zone,
        people: recording.people,
        workspaces: recording.workspaces,
      },
      { random: () => 'f00d' },
    );
    const [system, user] = request.messages.map(({ content }) => content as string);
    // The question reaches the model only inside its block.
    expect(system).not.toContain(fixture.question);
    expect(user).toContain(fixture.question);
    expect(
      user?.startsWith(fixture.provenance === 'self' ? '<question' : '<external_content'),
    ).toBe(true);

    const { client, bodies } = replay(fixture.response.content, fixture.response.model);
    const answer = await client.chat({
      task,
      tenantId,
      messages: request.messages,
      thirdParty: request.thirdParty,
      output: { name: 'search_rewrite', schema: searchRewriteSchema },
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.messages).toEqual(request.messages);
    if (request.thirdParty) expect(bodies[0]?.provider?.zdr).toBe(true);

    const plan = resolveSearchRewrite(answer.output, request.handles, fixture.question, ctx);
    expect(plan).toMatchObject({
      queries: fixture.expect.queries,
      filters: {
        personIds: fixture.expect.people,
        workspaceIds: fixture.expect.workspaces,
        dates: fixture.expect.dates,
      },
      unknownHandles: fixture.expect.unknown_handles ?? [],
      rewritten: true,
    });
    expect(plan.time?.issue ?? null).toBe(fixture.expect.time_issue ?? null);
    if (fixture.expect.rule) expect(plan.time?.rule).toBe(fixture.expect.rule);
    expect(plan.time?.calendarUnconfirmed ?? null).toBe(
      fixture.expect.calendar_unconfirmed ?? null,
    );
  });
});
