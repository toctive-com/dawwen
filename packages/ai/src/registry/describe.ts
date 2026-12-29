// SPDX-License-Identifier: AGPL-3.0-only
// What Settings shows for a task (03-ai §1.7): where each part of the chain comes from, what is wrong with a model, and
// its last eval score. Also the check of the default chains after a catalog sync (§1.6).
import { TASK_KEYS, TASKS, type TaskKey } from './defaults.js';
import type { Override } from './override.js';
import {
  type Layers,
  type ResolveOptions,
  type ResolveProblem,
  type ResolvedTask,
  resolveTask,
  whyNot,
} from './resolve.js';
import type { EvalScore, EvalScores } from './scores.js';
import { type Capability, type Params, type TaskDef, WITHOUT_MODEL } from './types.js';

/** Which layer set a field (03-ai §1.3). The request layer is never shown: it lives for one call. */
export type Layer = 'default' | 'env' | 'tenant';

/** Why the model would be left out, as `whyNot` says. */
export type ModelProblem = NonNullable<ReturnType<typeof whyNot>>;

export interface ModelState {
  id: string;
  /** Null: the task can use it. */
  problem: ModelProblem | null;
  /** Undefined: never evaluated for this task, which Settings shows as a warning. */
  evalScore: EvalScore | undefined;
}

export interface TaskConfigView {
  key: TaskKey;
  requires: readonly Capability[];
  latency: TaskDef['latency'];
  /** Read-only in Settings. */
  promptVersion: string;
  maxOutputTokens: number;
  defaults: TaskDef['chain'] & { params: Params };
  /** What the tenant changed; empty when nothing. */
  tenant: Override;
  primary: { layer: Layer; model: ModelState };
  fallbacks: { layer: Layer; models: ModelState[] };
  /** A model, or `greedy`, `template` or `pause`, which are no model and have no state. */
  budgetFallback: { layer: Layer; model: ModelState | { id: string } };
  params: { layer: Layer; value: Params };
  /** What a call runs with now. */
  resolved: ResolvedTask;
  problems: ResolveProblem[];
}

export interface DescribeOptions extends ResolveOptions {
  scores: EvalScores;
}

const layerOf = (field: keyof Override, { env, tenant }: Layers): Layer =>
  tenant?.[field] !== undefined ? 'tenant' : env?.[field] !== undefined ? 'env' : 'default';

const isModel = (value: string) => !WITHOUT_MODEL.some((name) => name === value);

/** The configuration of one task, layer by layer. `layers.request` is ignored. */
export function describeTask(
  key: TaskKey,
  { env, tenant }: Pick<Layers, 'env' | 'tenant'>,
  options: DescribeOptions,
): TaskConfigView {
  const def = TASKS[key];
  const layers = { env, tenant };
  const state = (id: string): ModelState => ({
    id,
    problem: whyNot(def, id, options) ?? null,
    evalScore: options.scores(key, id),
  });
  const pick = <F extends 'primary' | 'fallbacks' | 'budgetFallback'>(field: F) =>
    tenant?.[field] ?? env?.[field] ?? def.chain[field];
  const budgetFallback = pick('budgetFallback');
  const { task, problems } = resolveTask(key, layers, options);
  return {
    key,
    requires: def.requires,
    latency: def.latency,
    promptVersion: task.promptVersion,
    maxOutputTokens: def.budget.maxOutputTokens,
    defaults: { ...def.chain, params: def.params },
    tenant: tenant ?? {},
    primary: { layer: layerOf('primary', layers), model: state(pick('primary')) },
    fallbacks: { layer: layerOf('fallbacks', layers), models: pick('fallbacks').map(state) },
    budgetFallback: {
      layer: layerOf('budgetFallback', layers),
      model: isModel(budgetFallback) ? state(budgetFallback) : { id: budgetFallback },
    },
    params: {
      layer: tenant?.params ? 'tenant' : env?.params ? 'env' : 'default',
      value: task.params,
    },
    resolved: task,
    problems,
  };
}

export interface MissingDefault {
  task: TaskKey;
  model: string;
  problem: ModelProblem;
}

/**
 * The models of the default chains that the catalog no longer offers for their task. Each one needs a person: the chain
 * still runs without it, but the defaults are what every tenant relies on (03-ai §1.6). Providers of speech that are
 * used directly are not in the catalog and are not checked here.
 */
export function missingDefaults(options: ResolveOptions): MissingDefault[] {
  return TASK_KEYS.flatMap((task) => {
    const def = TASKS[task];
    const { primary, fallbacks, budgetFallback } = def.chain;
    const models = [...new Set([primary, ...fallbacks, budgetFallback])].filter(isModel);
    return models.flatMap((model) => {
      const problem = whyNot(def, model, { ...options, hasDirect: () => true });
      return problem ? [{ task, model, problem }] : [];
    });
  });
}

/** `unavailable`: unknown, ended, or a direct provider without a key. `capability`: cannot do the task. */
export type OverrideIssueKind = 'unavailable' | 'capability' | 'duplicate' | 'budget';

export interface OverrideIssue {
  /** Such as `primary`, `fallbacks.1` or `params.max_tokens`: a name, never a value. */
  field: string;
  kind: OverrideIssueKind;
}

const KIND_OF: Record<ModelProblem, OverrideIssueKind> = {
  unknown_model: 'unavailable',
  model_gone: 'unavailable',
  provider_not_set_up: 'unavailable',
  missing_capability: 'capability',
  only_for_speech: 'capability',
};

export interface OverrideCheck {
  issues: OverrideIssue[];
  /** Models of the override without an eval result for the task. Saving them needs an explicit confirmation (F0.9). */
  unevaluated: { field: string; model: string }[];
}

/**
 * Checks what a tenant wants to save before it is saved (F0.9 AC 2). `resolveTask` would drop a bad model quietly at
 * run time; Settings must refuse it instead, so the owner sees what will run.
 */
export function checkOverride(
  key: TaskKey,
  override: Override,
  options: DescribeOptions,
): OverrideCheck {
  const def = TASKS[key];
  const issues: OverrideIssue[] = [];
  const models: { field: string; model: string }[] = [];
  const check = (field: string, model: string) => {
    models.push({ field, model });
    const problem = whyNot(def, model, options);
    if (problem) issues.push({ field, kind: KIND_OF[problem] });
  };
  if (override.primary !== undefined) check('primary', override.primary);
  override.fallbacks?.forEach((model, index) => check(`fallbacks.${index}`, model));
  if (override.budgetFallback !== undefined && isModel(override.budgetFallback)) {
    check('budgetFallback', override.budgetFallback);
  }

  const primary = override.primary ?? def.chain.primary;
  const seen = new Set([primary]);
  override.fallbacks?.forEach((model, index) => {
    if (seen.has(model)) issues.push({ field: `fallbacks.${index}`, kind: 'duplicate' });
    seen.add(model);
  });
  const maxTokens = override.params?.max_tokens;
  if (maxTokens !== undefined && maxTokens > def.budget.maxOutputTokens) {
    issues.push({ field: 'params.max_tokens', kind: 'budget' });
  }
  const unevaluated = models.filter(({ model }) => !options.scores(key, model));
  return { issues, unevaluated };
}
