// SPDX-License-Identifier: AGPL-3.0-only
// "Try this model" (F0.9, T0.9-08) against Postgres. No model is ever called: the provider is a fake fetch that answers
// with each sample's recorded answer, or the fake provider of `AI_FAKE=1`.
import { priceOf, readSnapshot, TASKS } from '@dawwen/ai';
import { deterministicId, SYSTEM_TENANT_ID } from '@dawwen/core';
import { schema } from '@dawwen/db';
import { tryRequest, trySamples } from '@dawwen/pipeline';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type DeviceInput, SessionService } from '../auth/sessions.js';
import { A, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';
import type { AiOptions } from './ai-config.module.js';

const TASK = 'text.cleanup';
const SAMPLE = 'cleanup-fillers';
const CURRENT = TASKS[TASK].chain.primary;
/** In the snapshot, with structured output, and not the default of the task. */
const TRIED = 'openai/gpt-6-luna';
const MEMBER = testId(113);
const phone: DeviceInput = {
  platform: 'ios',
  form_factor: 'phone',
  app_version: '1.0',
  locale: 'ar',
};

interface Sent {
  models: string[];
  messages: { role: string; content: string }[];
  provider: { data_collection?: string; zdr?: boolean };
  session_id: string;
}

const CATALOG = new Map(readSnapshot().models.map((model) => [model.id, model]));
/** The list price of requests of a model, without any discount for cached input. */
const listPrice = (model: string, input: number, output: number) =>
  priceOf(CATALOG.get(model), input, output) ?? Number.NaN;

const answered = (model: string, content: string, usage: object) =>
  Response.json({ model, choices: [{ finish_reason: 'stop', message: { content } }], usage });
const RECORDED = () => tryRequest(TASK, SAMPLE)?.recorded ?? '';
/** Fails the schema of `text.cleanup`: `clean` is never empty. */
const BAD = '{"clean": ""}';

/** A provider that keeps what it was sent; `answer` decides per model. */
function fakeProvider() {
  const sent: Sent[] = [];
  let answer = (model: string): Response =>
    Response.json({
      id: `gen-${model}`,
      model,
      provider: 'Recorded',
      choices: [
        {
          finish_reason: 'stop',
          message: { content: tryRequest(TASK, SAMPLE)?.recorded ?? '' },
        },
      ],
      usage: {
        prompt_tokens: 1000,
        completion_tokens: 100,
        cost: model === CURRENT ? 0.0003 : 0.0009,
      },
    });
  const fetch: typeof globalThis.fetch = (_url, init = {}) => {
    const body = JSON.parse(init.body as string) as Sent;
    sent.push(body);
    return Promise.resolve(answer(body.models[0] ?? ''));
  };
  return {
    sent,
    fetch,
    answerWith: (next: typeof answer) => {
      answer = next;
    },
  };
}

async function start(ai: AiOptions) {
  const stack = await startAuthStack({}, { ai });
  const { takenAt, models } = readSnapshot();
  const seen = new Date(takenAt);
  await stack.owner.insert(schema.ai_model_catalog).values(
    models.map((one) => ({
      id: deterministicId(SYSTEM_TENANT_ID, 'ai_model_catalog', one.id),
      tenant_id: SYSTEM_TENANT_ID,
      model_id: one.id,
      kind: one.kind,
      path: one.path,
      dims: one.dims && [...one.dims],
      capabilities: [...one.capabilities],
      price: one.price,
      reasoning: one.reasoning,
      context_length: one.contextLength,
      has_batch: one.hasBatch,
      has_zdr: one.hasZdr,
      expires_on: one.expiresOn,
      first_seen: seen,
      last_seen: seen,
      deprecated_at: null,
    })),
  );
  const signIn = async (tenantId: string, userId: string) => {
    const { tokens } = await stack.db.withTenant({ tenantId }, (tx) =>
      stack.app
        .get(SessionService)
        .start(
          tx,
          { tenantId, userId, device: phone, method: 'magic_link' },
          { ip: '203.0.113.9', userAgent: 'test' },
        ),
    );
    return tokens.access_token;
  };
  await stack.owner.insert(schema.users).values({
    tenant_id: A.tenant,
    id: MEMBER,
    email: 'member-try@example.com',
    display_name: 'x',
    role: 'member',
    locale: 'en',
    timezone: 'Africa/Cairo',
  });
  const tokens: Record<string, string> = {
    a: await signIn(A.tenant, A.user),
    b: await signIn(B.tenant, B.user),
    member: await signIn(A.tenant, MEMBER),
  };
  const call = (method: 'GET' | 'POST' | 'PUT', url: string, who?: string, payload?: object) =>
    stack.app.inject({
      method,
      url,
      headers: who ? { authorization: `Bearer ${tokens[who] ?? ''}` } : {},
      ...(payload && { payload: payload as Record<string, unknown> }),
    });
  return { stack, call };
}

describe('with a provider', () => {
  const provider = fakeProvider();
  let stack: AuthStack;
  let call: Awaited<ReturnType<typeof start>>['call'];
  const run = (payload: object, who = 'a') => call('POST', '/v1/ai/try', who, payload);

  beforeAll(async () => {
    ({ stack, call } = await start({ apiKey: 'sk-or-test', fetch: provider.fetch }));
  }, 180_000);
  afterAll(() => stack.close(), CONTAINER_STOP_MS);

  test('GET /v1/ai/samples lists the stored synthetic samples of a task, and none for a task without', async () => {
    const response = await call('GET', `/v1/ai/samples?task=${TASK}`, 'a');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      samples: trySamples(TASK).map(({ id, text, source }) => ({ id, text, source })),
    });
    expect((await call('GET', '/v1/ai/samples?task=extract.items', 'a')).json()).toEqual({
      samples: [],
    });
    expect((await call('GET', '/v1/ai/samples?task=no.task', 'a')).statusCode).toBe(400);
  });

  test('runs the sample with the current model and the tried one, side by side with cost and latency', async () => {
    provider.sent.length = 0;
    const response = await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE });
    expect(response.statusCode).toBe(200);
    const clean = 'لازم أكلم المورد بكرة عشان الطلبية بتاعة المنيو.';
    expect(response.json()).toMatchObject({
      task_key: TASK,
      sample_id: SAMPLE,
      current: {
        model: CURRENT,
        served_model: CURRENT,
        status: 'done',
        text: clean,
        output: { clean },
        error_code: null,
        cost_usd: 0.0003,
        cost_source: 'provider_reported',
        requests: 1,
        input_tokens: 1000,
        output_tokens: 100,
      },
      tried: { model: TRIED, status: 'done', text: clean, cost_usd: 0.0009 },
    });
    const { current, tried } = response.json<{ current: { latency_ms: number }; tried: object }>();
    expect(Number.isInteger(current.latency_ms) && current.latency_ms >= 0).toBe(true);
    // One model per request, no fallbacks: each side is the model it names. Never a training provider (D-027).
    expect(provider.sent.map(({ models }) => models).sort()).toEqual([[CURRENT], [TRIED]].sort());
    for (const body of provider.sent) {
      expect(body.provider.data_collection).toBe('deny');
      expect(JSON.stringify(body.messages)).toContain('آآ يعني لازم اكلم المورد');
    }
    expect(tried).toMatchObject({ served_model: TRIED });
    const { current: side } = response.json<{ current: { list_cost_usd: number } }>();
    expect(side.list_cost_usd).toBeCloseTo(listPrice(CURRENT, 1000, 100), 12);
  });

  test("each run is recorded with override_source='settings_try', and its cost counts", async () => {
    const rows = await stack.owner
      .select()
      .from(schema.ai_usage)
      .where(and(eq(schema.ai_usage.tenant_id, A.tenant), eq(schema.ai_usage.task_key, TASK)));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((row) => row.override_source === 'settings_try')).toBe(true);
    expect(rows.map((row) => row.requested_chain)).toEqual(
      expect.arrayContaining([[CURRENT], [TRIED]]),
    );
    expect(rows.every((row) => row.user_id === A.user)).toBe(true);
  });

  test("the current side follows the tenant's own main model and parameters", async () => {
    const saved = await call('PUT', '/v1/ai/config', 'a', {
      task_key: TASK,
      primary: TRIED,
      params: { max_tokens: 321 },
      confirm_unevaluated: true,
    });
    expect(saved.statusCode).toBe(200);
    provider.sent.length = 0;
    const response = await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE });
    await call('PUT', '/v1/ai/config', 'a', { task_key: TASK });
    // The same model on both sides is asked once.
    expect(response.json()).toMatchObject({ current: { model: TRIED }, tried: { model: TRIED } });
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]).toMatchObject({ max_tokens: 321 });
  });

  test('a model that fails after its repair is a run with its error code, and its cost still counts', async () => {
    provider.answerWith((model) =>
      model === TRIED
        ? answered(model, BAD, { prompt_tokens: 1000, completion_tokens: 5, cost: 0.0001 })
        : answered(model, RECORDED(), {
            prompt_tokens: 1000,
            completion_tokens: 100,
            cost: 0.0003,
          }),
    );
    const response = await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      current: { status: 'done', error_code: null, requests: 1 },
      tried: {
        status: 'failed',
        error_code: 'E_AI_BAD_ANSWER',
        text: null,
        output: null,
        // The first answer and its repair were both paid for.
        requests: 2,
        cost_source: 'provider_reported',
        input_tokens: 2000,
        output_tokens: 10,
      },
    });
    const { tried } = response.json<{ tried: { cost_usd: number; list_cost_usd: number } }>();
    expect(tried.cost_usd).toBeCloseTo(0.0002, 12);
    expect(tried.list_cost_usd).toBeCloseTo(listPrice(TRIED, 2000, 10), 12);
  });

  test('a model that needed a repair shows the cost of both requests, not only the last', async () => {
    const asked = new Map<string, number>();
    provider.answerWith((model) => {
      const times = (asked.get(model) ?? 0) + 1;
      asked.set(model, times);
      return model === TRIED && times === 1
        ? answered(model, BAD, { prompt_tokens: 1000, completion_tokens: 5, cost: 0.0001 })
        : answered(model, RECORDED(), {
            prompt_tokens: 1100,
            completion_tokens: 100,
            cost: 0.0009,
          });
    });
    const response = await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE });
    expect(response.json()).toMatchObject({
      tried: { status: 'done', requests: 2, input_tokens: 2100, output_tokens: 105 },
    });
    const { tried } = response.json<{ tried: { cost_usd: number } }>();
    expect(tried.cost_usd).toBeCloseTo(0.001, 12);
  });

  test("each side has its own prompt cache, and the list cost ignores the cache's discount", async () => {
    provider.sent.length = 0;
    provider.answerWith((model) =>
      model === CURRENT
        ? // The current model found its prompt cached: it paid less than its list price.
          answered(model, RECORDED(), {
            prompt_tokens: 1000,
            completion_tokens: 100,
            prompt_tokens_details: { cached_tokens: 900 },
            cost: 0.00001,
          })
        : answered(model, RECORDED(), {
            prompt_tokens: 1000,
            completion_tokens: 100,
            cost: 0.0009,
          }),
    );
    const response = await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE });
    const sessions = new Map(provider.sent.map((body) => [body.models[0], body.session_id]));
    expect(sessions.get(CURRENT)).not.toBe(sessions.get(TRIED));
    const { current, tried } = response.json<{
      current: { cost_usd: number; list_cost_usd: number };
      tried: { list_cost_usd: number };
    }>();
    // What was paid is shown as paid; the comparison uses the list price of both.
    expect(current.cost_usd).toBe(0.00001);
    expect(current.list_cost_usd).toBeCloseTo(listPrice(CURRENT, 1000, 100), 12);
    expect(tried.list_cost_usd).toBeCloseTo(listPrice(TRIED, 1000, 100), 12);
  });

  test('a route sample names the workspace and project in its line', async () => {
    const recorded = tryRequest('route.workspace', 'route-restaurant')?.recorded ?? '';
    provider.answerWith((model) =>
      Response.json({
        model,
        choices: [{ finish_reason: 'stop', message: { content: recorded } }],
        usage: { prompt_tokens: 800, completion_tokens: 40, cost: 0.0002 },
      }),
    );
    const response = await run({
      task_key: 'route.workspace',
      model: TRIED,
      sample_id: 'route-restaurant',
    });
    const { tried } = response.json<{ tried: { status: string; text: string } }>();
    expect(tried.status).toBe('done');
    expect(tried.text).toContain('مطعم الشيخ زايد · منيو رمضان');
  });

  test('[F0.9-AC2] refuses a model the task cannot use, an unknown model and an unknown sample', async () => {
    const speech = await run({ task_key: TASK, model: 'deepgram/nova-3', sample_id: SAMPLE });
    expect(speech.statusCode).toBe(422);
    expect(speech.json()).toMatchObject({ code: 'E_MODEL_CAPABILITY', fields: ['model'] });
    const unknown = await run({ task_key: TASK, model: 'test/none', sample_id: SAMPLE });
    expect(unknown.json()).toMatchObject({ code: 'E_MODEL_UNAVAILABLE', fields: ['model'] });
    const sample = await run({ task_key: TASK, model: TRIED, sample_id: 'route-restaurant' });
    expect(sample.statusCode).toBe(400);
    expect(sample.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['sample_id'] });
    // Never a client-chosen override beyond the model: other fields are refused.
    const extra = await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE, fallbacks: [] });
    expect(extra.statusCode).toBe(400);
  });

  test("waits once the month's AI cap is reached (E_BUDGET_CAPPED)", async () => {
    await stack.owner
      .update(schema.ai_budgets)
      .set({ state: 'capped', spent_usd: 50, cap_usd: 50 })
      .where(eq(schema.ai_budgets.tenant_id, A.tenant));
    provider.sent.length = 0;
    const response = await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'E_BUDGET_CAPPED' });
    expect(provider.sent).toHaveLength(0);
    await stack.owner
      .update(schema.ai_budgets)
      .set({ state: 'ok', spent_usd: 0 })
      .where(eq(schema.ai_budgets.tenant_id, A.tenant));
  });

  test('owner only: a member gets 403 before any check, and no session gets 401', async () => {
    provider.sent.length = 0;
    for (const model of [TRIED, 'test/none', 'deepgram/nova-3']) {
      const response = await run({ task_key: TASK, model, sample_id: SAMPLE }, 'member');
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ code: 'E_FORBIDDEN' });
    }
    expect((await call('GET', `/v1/ai/samples?task=${TASK}`, 'member')).statusCode).toBe(403);
    expect((await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE }, '')).statusCode).toBe(
      401,
    );
    expect(provider.sent).toHaveLength(0);
  });

  test("one tenant's try is recorded in its own tenant only", async () => {
    await run({ task_key: TASK, model: TRIED, sample_id: SAMPLE }, 'b');
    const rows = await stack.owner
      .select({ tenant: schema.ai_usage.tenant_id, user: schema.ai_usage.user_id })
      .from(schema.ai_usage)
      .where(eq(schema.ai_usage.tenant_id, B.tenant));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(({ user }) => user === B.user)).toBe(true);
  });
});

describe('with AI_FAKE=1', () => {
  let stack: AuthStack;
  let call: Awaited<ReturnType<typeof start>>['call'];

  beforeAll(async () => {
    ({ stack, call } = await start({ fake: true }));
  }, 180_000);
  afterAll(() => stack.close(), CONTAINER_STOP_MS);

  test('answers every sample with its recorded answer, estimates the cost, and records nothing', async () => {
    for (const task of ['text.cleanup', 'route.workspace'] as const) {
      for (const { id } of trySamples(task)) {
        const response = await call('POST', '/v1/ai/try', 'a', {
          task_key: task,
          model: TRIED,
          sample_id: id,
        });
        expect(response.statusCode).toBe(200);
        const { current, tried } = response.json<{
          current: { status: string; cost_source: string; text: string };
          tried: { status: string; cost_usd: number; text: string };
        }>();
        expect(current).toMatchObject({ status: 'done', cost_source: 'estimated' });
        expect(tried.status).toBe('done');
        expect(tried.cost_usd).toBeGreaterThan(0);
        expect(tried.text).toBe(current.text);
      }
    }
    expect(
      await stack.owner
        .select()
        .from(schema.ai_usage)
        .where(eq(schema.ai_usage.tenant_id, A.tenant)),
    ).toEqual([]);
  });
});
