// SPDX-License-Identifier: AGPL-3.0-only
// Replays the recorded answers of `close.day` v1 (packages/ai/prompts/close.day/fixtures) through the real client, with
// no network: the prompt renders from the plan's persisted handle map, the answer passes the schema, the handles map to
// the right plan entries and every day is resolved by F2.4 in code.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  closeDayResultSchema,
  createAiClient,
  PROMPTS_DIR,
  readSnapshot,
  resolveTask,
} from '@dawwen/ai';
import {
  calendarProvider,
  fromLocal,
  type LocalDate,
  parseIsoDate,
  resolveContext,
  umAlQura,
} from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import {
  CLOSE_DAY_PROMPT_VERSION,
  type CloseDayEntry,
  type CloseDayNeed,
  type CloseDayOpenItem,
  type CloseDayPreviewMove,
  type PlanHandleMap,
  renderCloseDayRequest,
  resolveCloseDayAnswer,
} from './close-day.js';

interface ExpectedMove {
  id: string;
  action: string;
  date: string | null;
  needs: CloseDayNeed[];
  person?: string;
}
interface Fixture {
  id: string;
  covers: string[];
  plan: string;
  now: string;
  rollover: 'fajr' | 'midnight';
  work_days: number[];
  answer: string;
  response: { model: string; content: string };
  expect: {
    moves: ExpectedMove[];
    extra_moves: ExpectedMove[];
    unknown_handles: string[];
    understood: 'all' | 'part' | 'none';
    third_party: boolean;
    insights?: string[];
  };
}
interface Plan {
  plan_day: string;
  entries: CloseDayEntry[];
  open_items: CloseDayOpenItem[];
  handle_map: PlanHandleMap | null;
}
interface Recording {
  task: string;
  prompt_version: string;
  synthetic: boolean;
  source: string;
  plans: Record<string, Plan>;
  cases: Fixture[];
}

const ZONE = 'Africa/Cairo';
const file = join(PROMPTS_DIR, 'close.day', 'fixtures', `v${CLOSE_DAY_PROMPT_VERSION}.json`);
const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording;
const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const task = resolveTask('close.day', {}, { catalog, now: new Date('2027-01-01') }).task;
const tenantId = '00000000-0000-4000-8000-000000000001';

const fajr = (date: LocalDate) => {
  const at = fromLocal({ ...date, hour: 4, minute: 52 }, ZONE).instant;
  return { fajr: at, sunrise: at, dhuhr: at, asr: at, maghrib: at, isha: at };
};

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
            usage: { prompt_tokens: 1800, completion_tokens: 300, cost: 0.002 },
          }),
          { headers: { 'x-generation-id': 'gen-1' } },
        ),
      );
    },
  });
  return { client, bodies };
}

const shape = ({ id, action, target, needs, personMention }: CloseDayPreviewMove) => ({
  id,
  action,
  date: target?.date ?? null,
  needs,
  ...(personMention === null ? {} : { person: personMention }),
});

describe('close.day v1 recorded fixtures', () => {
  test('are for this task and prompt version, and say they are synthetic', () => {
    expect(recording).toMatchObject({ task: 'close.day', prompt_version: task.promptVersion });
    expect(recording.synthetic).toBe(true);
  });

  test('cover the F5.3 answers, handles, days and the fallback', () => {
    const covered = new Set(recording.cases.flatMap(({ covers }) => covers));
    for (const kind of [
      'egyptian',
      'franco',
      'code-switch',
      'bulk',
      'exception',
      'delegate',
      'someday',
      'extra-item',
      'hallucination',
      'unparseable',
      'before-fajr',
      'days-off',
      'external',
      'injection',
    ]) {
      expect(covered, kind).toContain(kind);
    }
    expect(new Set(recording.cases.map(({ id }) => id)).size).toBe(recording.cases.length);
  });

  test.each(recording.cases)('$id', async (fixture) => {
    const plan = recording.plans[fixture.plan];
    if (!plan) throw new Error(`unknown plan ${fixture.plan}`);
    const input = {
      answer: fixture.answer,
      planDay: parseIsoDate(plan.plan_day) as LocalDate,
      entries: plan.entries,
      openItems: plan.open_items,
      handleMap: plan.handle_map,
    };
    const request = renderCloseDayRequest(input, { random: () => 'f00d' });
    const [system, user] = request.messages.map(({ content }) => content as string);
    // The answer reaches the model only inside its block; ids never reach it.
    expect(system).not.toContain(fixture.answer);
    expect(user).toContain(fixture.answer);
    for (const { id } of [...plan.entries, ...plan.open_items]) {
      expect(`${system ?? ''}${user ?? ''}`).not.toContain(id);
    }
    expect(request.thirdParty).toBe(fixture.expect.third_party);

    const { client, bodies } = replay(fixture.response.content, fixture.response.model);
    const answer = await client.chat({
      task,
      tenantId,
      messages: request.messages,
      thirdParty: request.thirdParty,
      output: { name: 'close_day', schema: closeDayResultSchema },
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.messages).toEqual(request.messages);
    if (request.thirdParty) expect(bodies[0]?.provider?.zdr).toBe(true);

    const ctx = resolveContext({
      now: new Date(fixture.now),
      zone: ZONE,
      time_prefs: { day_rollover: fixture.rollover },
      workspace: { work_days: fixture.work_days, work_hours: null },
      prayer_times: fajr,
      hijri: umAlQura,
      calendar: calendarProvider(),
    });
    const preview = resolveCloseDayAnswer(answer.output, request, input, ctx);
    expect(preview.moves.map(shape)).toEqual(fixture.expect.moves);
    expect(preview.extraMoves.map(shape)).toEqual(fixture.expect.extra_moves);
    expect(preview.unknownHandles).toEqual(fixture.expect.unknown_handles);
    expect(preview.understood).toBe(fixture.expect.understood);
    if (fixture.expect.insights) expect(preview.insights).toEqual(fixture.expect.insights);
  });
});
