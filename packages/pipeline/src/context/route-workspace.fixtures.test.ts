// SPDX-License-Identifier: AGPL-3.0-only
// Replays the recorded answers of `route.workspace` v1 (packages/ai/prompts/route.workspace/fixtures) through the real
// client, with no network: the prompt renders, the answer passes the schema, and the handles map to the right ids.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createAiClient,
  PROMPTS_DIR,
  readSnapshot,
  resolveTask,
  routeResultSchema,
} from '@dawwen/ai';
import { describe, expect, test } from 'vitest';
import {
  renderRouteRequest,
  resolveRouteAnswer,
  ROUTE_PROMPT_VERSION,
  type RouteCorrection,
  type RouteWorkspace,
} from './route-workspace.js';

type Band = 'high' | 'medium' | 'low' | 'zero';
interface Fixture {
  id: string;
  covers: string[];
  tenant: string;
  provenance: 'self' | 'external' | 'mixed';
  text: string;
  recent_corrections: RouteCorrection[];
  response: { model: string; content: string };
  expect: {
    workspace: string | null;
    project: string | null;
    confidence: Band;
    reason_blank?: boolean;
    unknown_handles?: string[];
  };
}
interface Recording {
  task: string;
  prompt_version: string;
  synthetic: boolean;
  source: string;
  confidence_bands: Record<Band, [number, number]>;
  tenants: Record<string, { workspaces: RouteWorkspace[] }>;
  cases: Fixture[];
}

const file = join(PROMPTS_DIR, 'route.workspace', 'fixtures', `v${ROUTE_PROMPT_VERSION}.json`);
const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording;
const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const task = resolveTask('route.workspace', {}, { catalog, now: new Date('2026-12-29') }).task;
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
            usage: { prompt_tokens: 900, completion_tokens: 60, cost: 0.0012 },
          }),
          { headers: { 'x-generation-id': 'gen-1' } },
        ),
      );
    },
  });
  return { client, bodies };
}

describe('route.workspace v1 recorded fixtures', () => {
  test('are for this task and prompt version, and say they are synthetic', () => {
    expect(recording).toMatchObject({
      task: 'route.workspace',
      prompt_version: task.promptVersion,
    });
    expect(recording.synthetic).toBe(true);
  });

  test('cover Egyptian Arabic, Franco, English, aliases, projects, personal, ambiguous, no-match and external notes', () => {
    const covered = new Set(recording.cases.flatMap(({ covers }) => covers));
    for (const kind of [
      'egyptian',
      'franco',
      'english',
      'mixed-language',
      'alias',
      'project',
      'personal',
      'correction',
      'ambiguous',
      'no-match',
      'external',
      'injection',
      'hallucination',
    ]) {
      expect(covered, kind).toContain(kind);
    }
    expect(Object.keys(recording.tenants).length).toBeGreaterThanOrEqual(2);
    expect(new Set(recording.cases.map(({ id }) => id)).size).toBe(recording.cases.length);
  });

  test.each(recording.cases)('$id', async (fixture) => {
    const tenant = recording.tenants[fixture.tenant];
    if (!tenant) throw new Error(`unknown tenant ${fixture.tenant}`);
    const request = renderRouteRequest(
      {
        text: fixture.text,
        provenance: fixture.provenance,
        workspaces: tenant.workspaces,
        recentCorrections: fixture.recent_corrections,
      },
      { random: () => 'f00d' },
    );
    const [system, user] = request.messages.map(({ content }) => content as string);
    // The note reaches the model only inside its block, and the corrections of the case are in the prompt.
    expect(system).not.toContain(fixture.text);
    expect(user).toContain(fixture.text);
    for (const correction of fixture.recent_corrections) expect(system).toContain(correction.text);

    const { client, bodies } = replay(fixture.response.content, fixture.response.model);
    const answer = await client.chat({
      task,
      tenantId,
      messages: request.messages,
      thirdParty: request.thirdParty,
      output: { name: 'route', schema: routeResultSchema },
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.messages).toEqual(request.messages);
    if (request.thirdParty) expect(bodies[0]?.provider?.zdr).toBe(true);

    const decision = resolveRouteAnswer(answer.output, request.handles);
    const [low, high] = recording.confidence_bands[fixture.expect.confidence];
    expect(decision).toMatchObject({
      workspaceId: fixture.expect.workspace,
      projectId: fixture.expect.project,
      unknownHandles: fixture.expect.unknown_handles ?? [],
    });
    expect(decision.confidence).toBeGreaterThanOrEqual(low);
    if (fixture.expect.confidence === 'high' || fixture.expect.confidence === 'zero') {
      expect(decision.confidence).toBeLessThanOrEqual(high);
    } else {
      expect(decision.confidence).toBeLessThan(high);
    }
    expect(decision.reason === '').toBe(fixture.expect.reason_blank ?? false);
  });
});
