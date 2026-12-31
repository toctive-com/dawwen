// SPDX-License-Identifier: AGPL-3.0-only
// "Try this model" (F0.9 AI models, 03-ai §1.3 layer 4, §1.7): runs a task on a stored synthetic sample twice, with the
// tenant's current main model and with the model to try, each pinned by a per-request override with
// `override_source='settings_try'`, and returns both answers with their cost and latency side by side. Owner only and
// never an agent tool (03-ai §7.1 tier T4). Nothing of the tenant is sent: the samples are made up.
import {
  AiError,
  type Catalog,
  createAiClient,
  createUsageLog,
  type Override,
  type Overrides,
  readBudget,
  readCatalog,
  readTenantOverride,
  resolveTask,
  type TaskKey,
  TASKS,
  type UsageLog,
  whyNot,
} from '@dawwen/ai';
import type { DeviceSession } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { type TryRequest, tryRequest, trySamples } from '@dawwen/pipeline';
import { ApiError } from '../problem/api-error.js';
import { asOwner } from './owner.js';

export interface TryOptions {
  /** `OPENROUTER_API_KEY`. Without it and without `fake`, a try answers 503. */
  apiKey?: string | undefined;
  /** `AI_FAKE=1`: the provider gives each sample's recorded answer. No network, no cost, no `ai_usage` row. */
  fake?: boolean | undefined;
  /** Default: the global fetch. Tests give a fake: never a real provider. */
  fetch?: typeof fetch | undefined;
}

interface Dependencies extends TryOptions {
  env: Overrides;
  clock: () => Date;
  /** Milliseconds, for the latency of a run. */
  elapsed?: () => number;
  onError: (error: unknown) => void;
}

export interface TryRun {
  model: string;
  /** The model that answered, as the provider named it. */
  served_model: string | null;
  status: 'done' | 'failed';
  /** One line for the owner: the clean text, or the workspace and the reason. */
  text: string | null;
  output: unknown;
  error_code: string | null;
  cost_usd: number | null;
  cost_source: 'provider_reported' | 'estimated' | null;
  latency_ms: number;
  input_tokens: number | null;
  output_tokens: number | null;
}

export interface TryResult {
  task_key: TaskKey;
  sample_id: string;
  current: TryRun;
  tried: TryRun;
}

/** No log for the fake provider: its calls cost nothing. */
const NO_LOG: UsageLog = { record: () => Promise.resolve(), complete: () => Promise.resolve() };

/** Rough counts for the fake provider, so the cost of a model is estimated from its price as for a real call. */
const FAKE_INPUT_TOKENS = 1200;
const FAKE_OUTPUT_TOKENS = 120;

export class AiTryService {
  constructor(
    private readonly db: Database,
    private readonly options: Dependencies,
  ) {}

  /** The stored synthetic samples of a task; none for a task that cannot be tried yet. */
  async samples(session: DeviceSession, task: TaskKey) {
    await asOwner(this.db, session, () => Promise.resolve());
    return { samples: trySamples(task).map(({ id, text, source }) => ({ id, text, source })) };
  }

  async run(
    session: DeviceSession,
    {
      task_key: key,
      model,
      sample_id: sampleId,
    }: { task_key: TaskKey; model: string; sample_id: string },
  ): Promise<TryResult> {
    // Before any check, so a member learns nothing of the models or the samples.
    const tenant = await asOwner(this.db, session, (tx) => readTenantOverride(tx, key));
    const { fake, apiKey } = this.options;
    if (!fake && !apiKey) throw new ApiError('E_UNAVAILABLE');
    const request = tryRequest(key, sampleId);
    if (!request) throw new ApiError('E_INVALID_REQUEST', { fields: ['sample_id'] });
    const now = this.options.clock();
    const catalog = await readCatalog(this.db);
    const reason = whyNot(TASKS[key], model, { catalog, now });
    if (reason === 'missing_capability' || reason === 'only_for_speech') {
      throw new ApiError('E_MODEL_CAPABILITY', { fields: ['model'] });
    }
    if (reason !== undefined) throw new ApiError('E_MODEL_UNAVAILABLE', { fields: ['model'] });
    // A try is never needed: once the month's cap is reached, it waits like every other optional call (03-ai §8.2).
    const budget = await readBudget(this.db, session.tenantId, { now });
    if (budget.state === 'capped') throw new ApiError('E_BUDGET_CAPPED');

    const layers = { env: this.options.env[key], tenant: tenant?.override };
    const current = resolveTask(key, layers, { catalog, now }).task.models[0] ?? model;
    const client = createAiClient({
      apiKey: apiKey ?? 'fake',
      catalog: () => catalog,
      log: fake ? NO_LOG : createUsageLog(this.db, { clock: this.options.clock }),
      onError: this.options.onError,
      fetch: fake ? recordedFetch(request.recorded) : (this.options.fetch ?? globalThis.fetch),
    });
    const runOne = (pinned: string) =>
      this.runOne(client, session, key, pinned, layers, catalog, request);
    const currentRun = runOne(current);
    // The same model once only: the owner sees the same answer twice, and pays for one.
    const triedRun = model === current ? currentRun : runOne(model);
    const [currentResult, triedResult] = await Promise.all([currentRun, triedRun]);
    return { task_key: key, sample_id: sampleId, current: currentResult, tried: triedResult };
  }

  private async runOne(
    client: ReturnType<typeof createAiClient>,
    session: DeviceSession,
    key: TaskKey,
    model: string,
    layers: { env?: Override | undefined; tenant?: Override | undefined },
    catalog: Catalog,
    request: TryRequest,
  ): Promise<TryRun> {
    const override: Override = { primary: model, fallbacks: [] };
    const { task } = resolveTask(
      key,
      { ...layers, request: { source: 'settings_try', override } },
      { catalog, now: this.options.clock() },
    );
    const elapsed = this.options.elapsed ?? (() => performance.now());
    const began = elapsed();
    const latency = () => Math.max(0, Math.round(elapsed() - began));
    try {
      const answer = await client.chat({
        task,
        tenantId: session.tenantId,
        userId: session.userId,
        messages: request.messages,
        thirdParty: request.thirdParty,
        output: request.output,
        session: `settings_try:${key}`,
      });
      return {
        model,
        served_model: answer.model,
        status: 'done',
        text: request.summarize(answer.output),
        output: answer.output,
        error_code: null,
        cost_usd: answer.usage.costUsd,
        cost_source: answer.usage.costSource,
        latency_ms: latency(),
        input_tokens: answer.usage.inputTokens,
        output_tokens: answer.usage.outputTokens,
      };
    } catch (error) {
      // A failed model is an answer of the try, not a failure of the route: the owner compares it.
      if (!(error instanceof AiError)) throw error;
      return {
        model,
        served_model: null,
        status: 'failed',
        text: null,
        output: null,
        error_code: error.code,
        cost_usd: null,
        cost_source: null,
        latency_ms: latency(),
        input_tokens: null,
        output_tokens: null,
      };
    }
  }
}

/** The fake provider: the model asked answers with the sample's recorded answer, and no cost (the client estimates it). */
function recordedFetch(content: string): typeof fetch {
  return (_url, init = {}) => {
    const { models } = JSON.parse(init.body as string) as { models?: string[] };
    return Promise.resolve(
      // Without an id: there is no generation to ask about later.
      Response.json({
        model: models?.[0] ?? null,
        provider: 'Fake',
        choices: [{ finish_reason: 'stop', message: { content } }],
        usage: { prompt_tokens: FAKE_INPUT_TOKENS, completion_tokens: FAKE_OUTPUT_TOKENS },
      }),
    );
  };
}
