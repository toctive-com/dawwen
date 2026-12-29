// SPDX-License-Identifier: AGPL-3.0-only
// The AI settings of a tenant (F0.9, 03-ai §1.3, §1.7): what each task runs with, and the models it may choose.
import {
  type Capability,
  type CatalogModel,
  checkOverride,
  describeTask,
  type EvalScore,
  type EvalScores,
  type ModelState,
  type Override,
  type OverrideIssueKind,
  type Overrides,
  readCatalog,
  readTenantOverride,
  TASK_KEYS,
  type TaskConfigView,
  type TaskKey,
  TASKS,
  whyNot,
} from '@dawwen/ai';
import { deterministicId, type DeviceSession, type ErrorCode, setAiTaskConfig } from '@dawwen/core';
import { type Database, runCommand, schema, type Transaction } from '@dawwen/db';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { ApiError } from '../problem/api-error.js';
import type { aiTaskConfigChangeSchema, aiTaskConfigSchema } from './ai-config.dto.js';

export interface AiConfigOptions {
  /** The layer of the server environment, `DAWWEN_AI__…` (03-ai §1.3). */
  env: Overrides;
  scores: EvalScores;
  clock: () => Date;
  newId: () => string;
}

type TaskConfig = z.infer<typeof aiTaskConfigSchema>;
type Change = z.output<typeof aiTaskConfigChangeSchema>;

const scoreOf = (score: EvalScore | undefined) =>
  score
    ? { score: score.score, floors_met: score.floorsMet, evaluated_at: score.evaluatedAt }
    : null;

const stateOf = ({ id, problem, evalScore }: ModelState) => ({
  model_id: id,
  problem,
  eval_score: scoreOf(evalScore),
});

/** What Settings chooses for a task (F0.9). */
const CHOSEN = ['primary', 'fallbacks', 'budgetFallback', 'params'] as const;

/** The API speaks snake_case. */
const FIELD_NAMES: Record<string, string> = { budgetFallback: 'budget_fallback' };
const apiField = (field: string) => FIELD_NAMES[field] ?? field;

/** The first kind decides the code, so the owner fixes what blocks most first. */
const CODES: [OverrideIssueKind, ErrorCode][] = [
  ['unavailable', 'E_MODEL_UNAVAILABLE'],
  ['capability', 'E_MODEL_CAPABILITY'],
  ['duplicate', 'E_INVALID_REQUEST'],
  ['budget', 'E_INVALID_REQUEST'],
];

export class AiConfigService {
  constructor(
    private readonly db: Database,
    private readonly options: AiConfigOptions,
  ) {}

  /** The catalog's usable models, filtered by capability and, with a task, by what the task can use (F0.9 picker). */
  async models(
    session: DeviceSession,
    { task, requires = [] }: { task?: TaskKey | undefined; requires?: readonly Capability[] },
  ) {
    // Only the owner reads the settings, though the catalog itself is public facts.
    await this.inTenant(session, () => Promise.resolve());
    const catalog = await readCatalog(this.db);
    const now = this.options.clock();
    const needs = [...new Set([...requires, ...(task ? TASKS[task].requires : [])])];
    const fits = (model: CatalogModel) =>
      whyNot({ requires: needs }, model.id, { catalog, now }) === undefined;
    const models = [...catalog.values()]
      .filter(fits)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((model) => ({
        model_id: model.id,
        kind: model.kind,
        capabilities: [...model.capabilities],
        price: { ...model.price },
        context_length: model.contextLength,
        has_batch: model.hasBatch,
        has_zdr: model.hasZdr,
        reasoning: model.reasoning,
        expires_on: model.expiresOn,
        eval_score: task ? scoreOf(this.options.scores(task, model.id)) : null,
      }));
    return { models };
  }

  async config(session: DeviceSession): Promise<{ tasks: TaskConfig[] }> {
    const catalog = await readCatalog(this.db);
    return this.inTenant(session, async (tx) => {
      const tasks: TaskConfig[] = [];
      for (const key of TASK_KEYS) tasks.push(await this.describe(tx, key, catalog));
      return { tasks };
    });
  }

  /** Checks the change against the catalog and the task, then writes it with its history (`action_groups`, `ui`). */
  async change(session: DeviceSession, change: Change): Promise<TaskConfig> {
    // Before any check: a member must not learn which models exist or have eval scores from the codes.
    await this.inTenant(session, () => Promise.resolve());
    const key = change.task_key;
    const override: Override = {
      // Null and missing both mean the default; an empty list of fallbacks is a choice.
      ...(change.primary && { primary: change.primary }),
      ...(change.fallbacks && { fallbacks: change.fallbacks }),
      ...(change.budget_fallback && { budgetFallback: change.budget_fallback }),
      ...(change.params && Object.keys(change.params).length > 0 && { params: change.params }),
    };
    const catalog = await readCatalog(this.db);
    const { issues, unevaluated } = checkOverride(key, override, this.resolveOptions(catalog));
    for (const [kind, code] of CODES) {
      const fields = issues.filter((issue) => issue.kind === kind).map(({ field }) => field);
      if (fields.length > 0) throw new ApiError(code, { fields: fields.map(apiField) });
    }
    if (unevaluated.length > 0 && !change.confirm_unevaluated) {
      throw new ApiError('E_MODEL_UNEVALUATED', {
        fields: unevaluated.map(({ field }) => apiField(field)),
      });
    }
    return this.inTenant(session, async (tx) => {
      const { tenantId, userId, deviceId } = session;
      await runCommand(
        tx,
        setAiTaskConfig,
        {
          id: deterministicId(tenantId, 'ai_task_config', key),
          task_key: key,
          primary_model: override.primary ?? null,
          fallback_models: override.fallbacks ?? null,
          budget_fallback_model: override.budgetFallback ?? null,
          // JSON has no undefined.
          params: override.params
            ? Object.fromEntries(
                Object.entries(override.params).flatMap(([name, value]) =>
                  value === undefined ? [] : [[name, value]],
                ),
              )
            : null,
        },
        {
          session: { tenantId, userId },
          origin: {
            source: 'ui',
            actor: { kind: 'user', user_id: userId, device_id: deviceId },
            // Names of models are public facts, not content (F0.9 AC 3: the confirmed save is audited).
            ref: {
              task_key: key,
              unevaluated_confirmed: unevaluated.map(({ model }) => model),
            },
          },
          now: this.options.clock(),
          newId: this.options.newId,
        },
      );
      return this.describe(tx, key, catalog);
    });
  }

  /** AI settings are the owner's only (F0.9 Permissions); a member gets 403 for every route. */
  private inTenant<T>(
    { tenantId, userId }: DeviceSession,
    work: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    return this.db.withTenant({ tenantId, userId }, async (tx) => {
      const [user] = await tx
        .select({ role: schema.users.role })
        .from(schema.users)
        .where(eq(schema.users.id, userId));
      if (user?.role !== 'owner') throw new ApiError('E_FORBIDDEN');
      return work(tx);
    });
  }

  private resolveOptions(catalog: Awaited<ReturnType<typeof readCatalog>>) {
    // Direct speech providers need their keys in `tenant_secrets` (T0.9-09); until then none is set up.
    return {
      catalog,
      now: this.options.clock(),
      scores: this.options.scores,
      hasDirect: () => false,
    };
  }

  private async describe(
    tx: Transaction,
    key: TaskKey,
    catalog: Awaited<ReturnType<typeof readCatalog>>,
  ): Promise<TaskConfig> {
    const tenant = (await readTenantOverride(tx, key))?.override;
    return toDto(
      describeTask(key, { env: this.options.env[key], tenant }, this.resolveOptions(catalog)),
    );
  }
}

function toDto(view: TaskConfigView): TaskConfig {
  const { model: fallback } = view.budgetFallback;
  const isModel = 'problem' in fallback;
  return {
    task_key: view.key,
    requires: [...view.requires],
    latency: view.latency,
    prompt_version: view.promptVersion,
    max_output_tokens: view.maxOutputTokens,
    defaults: {
      primary: view.defaults.primary,
      fallbacks: [...view.defaults.fallbacks],
      budget_fallback: view.defaults.budgetFallback,
      params: view.defaults.params,
    },
    // `enabled` and the cost limit are not set here; a row always carries `enabled`.
    overridden: CHOSEN.some((field) => view.tenant[field] !== undefined),
    primary: { layer: view.primary.layer, model: stateOf(view.primary.model) },
    fallbacks: { layer: view.fallbacks.layer, models: view.fallbacks.models.map(stateOf) },
    budget_fallback: {
      layer: view.budgetFallback.layer,
      model: isModel ? stateOf(fallback) : null,
      without_model: isModel ? null : (fallback.id as 'greedy' | 'template' | 'pause'),
    },
    params: { layer: view.params.layer, value: view.params.value },
    resolved: {
      models: [...view.resolved.models],
      budget_fallback: view.resolved.budgetFallback,
      params: view.resolved.params,
      enabled: view.resolved.enabled,
      max_cost_usd: view.resolved.maxCostUsd,
      config_hash: view.resolved.configHash,
    },
    problems: view.problems.map((problem) => ({ ...problem })),
  };
}
