// SPDX-License-Identifier: AGPL-3.0-only
import { type CatalogModel, evalScoresOf, readSnapshot, TASK_KEYS, TASKS } from '@dawwen/ai';
import { deterministicId, SYSTEM_TENANT_ID } from '@dawwen/core';
import { schema } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type DeviceInput, SessionService } from '../auth/sessions.js';
import { A, type AuthStack, B, startAuthStack } from '../auth/testing/stack.js';

const TASK = 'extract.items';
const { primary, fallbacks } = TASKS[TASK].chain;
const SCORE = { score: 84.2, floorsMet: true, evaluatedAt: '2026-12-15' };
const MEMBER = testId(103);

const model = (id: string, more: Partial<CatalogModel> = {}): CatalogModel => ({
  id,
  kind: 'chat',
  path: 'chat',
  capabilities: ['structured', 'tools'],
  price: { prompt: '0.000001', completion: '0.000002' },
  reasoning: null,
  contextLength: 128_000,
  dims: null,
  hasBatch: true,
  hasZdr: true,
  expiresOn: null,
  deprecated: false,
  ...more,
});
/** Made-up models beside the release snapshot, so the default chains are valid. */
const TEST_MODELS = [
  model('test/new'),
  model('test/scored'),
  model('test/plain', { capabilities: ['tools'] }),
  model('test/gone', { deprecated: true }),
  model('test/listens', {
    kind: 'transcription',
    path: 'audio.transcriptions',
    capabilities: ['audio_in'],
  }),
];

let stack: AuthStack;
const tokens: Record<string, string> = {};

const phone: DeviceInput = {
  platform: 'ios',
  form_factor: 'phone',
  app_version: '1.0',
  locale: 'ar',
};

async function signIn(tenantId: string, userId: string): Promise<string> {
  const { tokens: issued } = await stack.db.withTenant({ tenantId }, (tx) =>
    stack.app
      .get(SessionService)
      .start(
        tx,
        { tenantId, userId, device: phone, method: 'magic_link' },
        { ip: '203.0.113.9', userAgent: 'test' },
      ),
  );
  return issued.access_token;
}

beforeAll(async () => {
  stack = await startAuthStack(
    {},
    {
      ai: {
        env: { 'text.cleanup': { primary: 'test/new' } },
        scores: evalScoresOf({ scores: { [TASK]: { [primary]: SCORE, 'test/scored': SCORE } } }),
      },
    },
  );
  const { takenAt, models } = readSnapshot();
  const seen = new Date(takenAt);
  await stack.owner.insert(schema.ai_model_catalog).values(
    [...models, ...TEST_MODELS].map((one) => ({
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
      deprecated_at: one.deprecated ? seen : null,
    })),
  );
  const common = { tenant_id: A.tenant, locale: 'en', timezone: 'Africa/Cairo' } as const;
  await stack.owner.insert(schema.users).values({
    ...common,
    id: MEMBER,
    email: 'member-a@example.com',
    display_name: 'x',
    role: 'member',
  });
  tokens['a'] = await signIn(A.tenant, A.user);
  tokens['b'] = await signIn(B.tenant, B.user);
  tokens['member'] = await signIn(A.tenant, MEMBER);
}, 180_000);
afterAll(() => stack.close(), CONTAINER_STOP_MS);

const call = (method: 'GET' | 'PUT', url: string, who?: string, payload?: object) =>
  stack.app.inject({
    method,
    url,
    headers: who ? { authorization: `Bearer ${tokens[who]}` } : {},
    ...(payload && { payload: payload as Record<string, unknown> }),
  });
const put = (payload: object, who = 'a') => call('PUT', '/v1/ai/config', who, payload);
const taskOf = async (who: string, key: string) => {
  const { tasks } = (await call('GET', '/v1/ai/config', who)).json<{
    tasks: { task_key: string }[];
  }>();
  return tasks.find(({ task_key }) => task_key === key) as Record<string, unknown>;
};
const rowOf = async (tenant: string, key = TASK) =>
  (
    await stack.owner
      .select()
      .from(schema.ai_task_config)
      .where(
        and(eq(schema.ai_task_config.tenant_id, tenant), eq(schema.ai_task_config.task_key, key)),
      )
  )[0];

describe('GET /v1/ai/models', () => {
  test('with a task: only models it can use, with their eval score for the task', async () => {
    const response = await call('GET', `/v1/ai/models?task=${TASK}`, 'a');
    expect(response.statusCode).toBe(200);
    const { models } = response.json<{
      models: { model_id: string; capabilities: string[]; eval_score: unknown }[];
    }>();
    const ids = models.map(({ model_id }) => model_id);
    expect(ids).toContain('test/new');
    expect(ids).toContain(primary);
    // [F0.9-AC2] the picker does not offer a model without `structured`; ended and speech-only models are left out.
    expect(ids).not.toContain('test/plain');
    expect(ids).not.toContain('test/gone');
    expect(ids).not.toContain('test/listens');
    expect(models.every(({ capabilities }) => capabilities.includes('structured'))).toBe(true);
    expect(models.find(({ model_id }) => model_id === 'test/scored')).toMatchObject({
      has_batch: true,
      has_zdr: true,
      context_length: 128_000,
      eval_score: { score: 84.2, floors_met: true, evaluated_at: '2026-12-15' },
    });
    expect(models.find(({ model_id }) => model_id === 'test/new')?.eval_score).toBeNull();
  });

  test('filters by a comma list of capabilities, and refuses one it does not know', async () => {
    const { models } = (await call('GET', '/v1/ai/models?requires=audio_in', 'a')).json<{
      models: { model_id: string; capabilities: string[] }[];
    }>();
    expect(models.map(({ model_id }) => model_id)).toContain('test/listens');
    expect(models.every(({ capabilities }) => capabilities.includes('audio_in'))).toBe(true);
    const wrong = await call('GET', '/v1/ai/models?requires=audio_in,telepathy', 'a');
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['requires'] });
    expect((await call('GET', '/v1/ai/models?task=no.task', 'a')).statusCode).toBe(400);
  });
});

describe('GET /v1/ai/config', () => {
  test('every task, each part with the layer that set it', async () => {
    const response = await call('GET', '/v1/ai/config', 'a');
    expect(response.statusCode).toBe(200);
    expect(response.json<{ tasks: unknown[] }>().tasks).toHaveLength(TASK_KEYS.length);
    expect(await taskOf('a', TASK)).toMatchObject({
      requires: ['structured'],
      prompt_version: '4',
      overridden: false,
      primary: {
        layer: 'default',
        model: { model_id: primary, problem: null, eval_score: { score: 84.2 } },
      },
      fallbacks: {
        layer: 'default',
        models: fallbacks.map((id) => ({ model_id: id, eval_score: null })),
      },
      resolved: { models: [primary, ...fallbacks], enabled: true },
      problems: [],
    });
    expect(await taskOf('a', 'text.cleanup')).toMatchObject({
      primary: { layer: 'env', model: { model_id: 'test/new' } },
      budget_fallback: { layer: 'default', model: null, without_model: 'greedy' },
    });
  });
});

describe('PUT /v1/ai/config', () => {
  test('[F0.9-AC2] refuses a model without a required capability with E_MODEL_CAPABILITY, and saves nothing', async () => {
    const response = await put({
      task_key: TASK,
      primary: 'test/plain',
      confirm_unevaluated: true,
    });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'E_MODEL_CAPABILITY', fields: ['primary'] });
    const speech = await put({
      task_key: TASK,
      fallbacks: ['test/listens'],
      confirm_unevaluated: true,
    });
    expect(speech.json()).toMatchObject({ code: 'E_MODEL_CAPABILITY', fields: ['fallbacks.0'] });
    expect(await rowOf(A.tenant)).toBeUndefined();
  });

  test('refuses unknown and ended models, repeats and a token limit above the task', async () => {
    expect(
      (
        await put({
          task_key: TASK,
          primary: 'test/unknown',
          fallbacks: ['test/gone'],
          confirm_unevaluated: true,
        })
      ).json(),
    ).toMatchObject({ code: 'E_MODEL_UNAVAILABLE', fields: ['primary', 'fallbacks.0'] });
    expect(
      (
        await put({
          task_key: TASK,
          primary: 'test/new',
          fallbacks: ['test/new'],
          confirm_unevaluated: true,
        })
      ).json(),
    ).toMatchObject({ code: 'E_INVALID_REQUEST', fields: ['fallbacks.0'] });
    const tooLong = await put({
      task_key: TASK,
      params: { max_tokens: TASKS[TASK].budget.maxOutputTokens + 1 },
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json()).toMatchObject({ fields: ['params.max_tokens'] });
    expect(
      (await put({ task_key: TASK, fallbacks: ['a/b', 'a/c', 'a/d', 'a/e'] })).statusCode,
    ).toBe(400);
    expect((await put({ task_key: TASK, enabled: false })).statusCode).toBe(400);
    expect(await rowOf(A.tenant)).toBeUndefined();
  });

  test('[F0.9-AC3] an unevaluated model needs the confirmation, and the confirmed save is audited', async () => {
    const refused = await put({ task_key: TASK, primary: 'test/new' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'E_MODEL_UNEVALUATED', fields: ['primary'] });
    expect(await rowOf(A.tenant)).toBeUndefined();

    const saved = await put({
      task_key: TASK,
      primary: 'test/new',
      fallbacks: ['test/scored'],
      params: { reasoning: 'low' },
      confirm_unevaluated: true,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      overridden: true,
      primary: { layer: 'tenant', model: { model_id: 'test/new', eval_score: null } },
      fallbacks: {
        layer: 'tenant',
        models: [{ model_id: 'test/scored', eval_score: { score: 84.2 } }],
      },
      budget_fallback: { layer: 'default' },
      params: { layer: 'tenant', value: { reasoning: 'low' } },
      resolved: { models: ['test/new', 'test/scored'] },
    });
    const row = await rowOf(A.tenant);
    expect(row).toMatchObject({
      id: deterministicId(A.tenant, 'ai_task_config', TASK),
      primary_model: 'test/new',
      fallback_models: ['test/scored'],
      budget_fallback_model: null,
      params: { reasoning: 'low' },
      updated_by: A.user,
    });
    const [log] = await stack.owner
      .select()
      .from(schema.action_log)
      .where(eq(schema.action_log.entity_id, row?.id ?? ''));
    expect(log).toMatchObject({
      command: 'ai.setTaskConfig',
      entity_type: 'ai_task_config',
      before: null,
    });
    const [group] = await stack.owner
      .select()
      .from(schema.action_groups)
      .where(eq(schema.action_groups.id, log?.group_id ?? ''));
    expect(group).toMatchObject({
      source: 'ui',
      actor: { kind: 'user', user_id: A.user },
      source_ref: { task_key: TASK, unevaluated_confirmed: ['test/new'] },
    });
  });

  test('a model with an eval result needs no confirmation; "Reset to default" clears the layer', async () => {
    const scored = await put({ task_key: TASK, primary: 'test/scored' });
    expect(scored.statusCode).toBe(200);
    expect(scored.json()).toMatchObject({
      primary: { layer: 'tenant', model: { model_id: 'test/scored' } },
    });

    const reset = await put({ task_key: TASK });
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toMatchObject({
      overridden: false,
      primary: { layer: 'default', model: { model_id: primary } },
      resolved: { models: [primary, ...fallbacks] },
    });
    expect(await rowOf(A.tenant)).toMatchObject({
      primary_model: null,
      fallback_models: null,
      budget_fallback_model: null,
      params: null,
    });
  });

  test("one tenant's change never reaches another tenant", async () => {
    await put({ task_key: 'route.workspace', primary: 'test/new', confirm_unevaluated: true });
    expect(await taskOf('b', 'route.workspace')).toMatchObject({
      overridden: false,
      primary: { layer: 'default' },
    });
    expect(await rowOf(B.tenant, 'route.workspace')).toBeUndefined();
  });
});

describe('who may', () => {
  test('owner only: a member gets 403 on every route, and no session gets 401', async () => {
    expect((await call('GET', '/v1/ai/models', 'member')).json()).toMatchObject({
      code: 'E_FORBIDDEN',
    });
    expect((await call('GET', '/v1/ai/config', 'member')).statusCode).toBe(403);
    const change = await put({ task_key: TASK, primary: 'test/scored' }, 'member');
    expect(change.statusCode).toBe(403);
    // The role is checked before the models: a member cannot probe the catalog or the eval scores through the codes.
    for (const primary of ['test/plain', 'test/unknown', 'test/new']) {
      const probe = await put({ task_key: TASK, primary }, 'member');
      expect(probe.statusCode).toBe(403);
      expect(probe.json()).toMatchObject({ code: 'E_FORBIDDEN' });
    }
    expect((await call('GET', '/v1/ai/config')).statusCode).toBe(401);
    expect((await call('GET', '/v1/ai/models')).statusCode).toBe(401);
    expect((await call('PUT', '/v1/ai/config', undefined, { task_key: TASK })).statusCode).toBe(
      401,
    );
  });
});
