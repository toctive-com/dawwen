// SPDX-License-Identifier: AGPL-3.0-only
// Decides how a task runs: the defaults, then the server, the tenant and the request (03-ai §1.3). Budget states and the
// routing of other people's content narrow the result further (§7.5, §8.2).
import { createHash } from 'node:crypto';
import { TASKS, type TaskKey } from './defaults.js';
import { directProvider, type Override, type Routing } from './override.js';
import {
  type Catalog,
  type CatalogModel,
  type Params,
  type TaskDef,
  WITHOUT_MODEL,
} from './types.js';

/** Who may change the configuration for one request: never the agent, and never what a client sends. */
export type OverrideSource = 'eval' | 'settings_try';

export interface Layers {
  env?: Override | undefined;
  tenant?: Override | undefined;
  request?: { source: OverrideSource; override: Override } | undefined;
}

export interface ResolveOptions {
  catalog: Catalog;
  now: Date;
  /** Whether a provider of speech that is used directly is set up. */
  hasDirect?: (provider: string) => boolean;
}

export interface ResolvedTask {
  key: TaskKey;
  enabled: boolean;
  /** The models in the order to try them. Never empty. */
  models: readonly string[];
  budgetFallback: string;
  params: Params;
  /** For the turn that ends a review with its result. */
  commitParams?: Params;
  routing: Routing;
  promptVersion: string;
  maxInputTokens: number;
  maxOutputTokens: number;
  maxCostUsd: number;
  timeoutMs: number;
  overrideSource: OverrideSource | null;
  /** The same for calls with the same configuration. */
  configHash: string;
}

type Reason =
  'unknown_model' | 'model_gone' | 'missing_capability' | 'provider_not_set_up' | 'only_for_speech';

export type ResolveProblem =
  /** The model was left out. */
  | { kind: 'model_skipped'; model: string; reason: Reason }
  /** Nothing of the configured chain can be used: the default chain runs. Somebody must look at this. */
  | { kind: 'default_chain_used' }
  /** The default chain fails the check too. It runs unchecked, because a wrong catalog must not stop a capture. */
  | { kind: 'default_chain_unchecked' };

export interface Resolution {
  task: ResolvedTask;
  problems: ResolveProblem[];
}

export function resolveTask(key: TaskKey, layers: Layers, options: ResolveOptions): Resolution {
  const def: TaskDef = TASKS[key];
  const problems: ResolveProblem[] = [];
  const usable = (model: string) => {
    const reason = whyNot(def, model, options);
    if (!reason) return true;
    const known = problems.some((p) => p.kind === 'model_skipped' && p.model === model);
    if (!known) problems.push({ kind: 'model_skipped', model, reason });
    return false;
  };

  const merged = merge(layers);
  const { primary, fallbacks, budgetFallback } = def.chain;
  const unique = (models: readonly string[]) => [...new Set(models)];
  const defaults = unique([primary, ...fallbacks]);
  const wanted = unique([merged.primary ?? primary, ...(merged.fallbacks ?? fallbacks)]);
  let models = wanted.filter(usable);
  if (models.length === 0) {
    problems.push({ kind: 'default_chain_used' });
    models = defaults.filter(usable);
  }
  const unchecked = models.length === 0;
  if (unchecked) {
    problems.push({ kind: 'default_chain_unchecked' });
    models = defaults;
  }

  const usableFallback = (model: string) =>
    WITHOUT_MODEL.some((name) => name === model) || usable(model);
  const withOverride = (base: Params) => ({ ...base, ...merged.params }) as Params;
  const params = withOverride(def.params);
  const config = {
    key,
    enabled: merged.enabled ?? true,
    models,
    budgetFallback:
      [merged.budgetFallback, budgetFallback].find((m) => m !== undefined && usableFallback(m)) ??
      (unchecked ? budgetFallback : 'pause'),
    params,
    ...(def.commitParams && { commitParams: withOverride(def.commitParams) }),
    routing: merged.routing ?? {},
    promptVersion: merged.promptVersion ?? def.promptVersion,
    maxInputTokens: def.budget.maxInputTokens,
    maxOutputTokens: params.max_tokens ?? def.budget.maxOutputTokens,
    maxCostUsd: merged.maxCostUsd ?? def.budget.maxCostUsd,
    timeoutMs: def.timeoutMs,
  };
  const task = {
    ...config,
    overrideSource: layers.request?.source ?? null,
    configHash: hash(config),
  };
  // A copy, so that the settings of the caller are not frozen too.
  return { task: freeze(structuredClone(task)), problems };
}

/** Field by field, and so inside `params`. */
function merge({ env, tenant, request }: Layers): Override {
  const layers = [env, tenant, request?.override].filter((layer) => layer !== undefined);
  return Object.assign({}, ...layers.map(defined), {
    params: Object.assign({}, ...layers.map(({ params }) => defined(params ?? {}))) as object,
  }) as Override;
}

const defined = (value: object) =>
  Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined));

/** Models that are not for chat do one thing, so they only fit a task that needs it. */
const PURPOSE = {
  chat: undefined,
  embedding: 'embeddings',
  transcription: 'audio_in',
  speech: 'audio_out',
} as const;

/** Why a task cannot use a model; undefined if it can. */
export function whyNot(
  { requires }: Pick<TaskDef, 'requires'>,
  model: string,
  { catalog, now, hasDirect = () => false }: ResolveOptions,
): Reason | undefined {
  const provider = directProvider(model);
  if (provider !== undefined) {
    if (!requires.some((need) => need === 'audio_in' || need === 'audio_out')) {
      return 'only_for_speech';
    }
    return hasDirect(provider) ? undefined : 'provider_not_set_up';
  }
  const found = catalog.get(model);
  if (!found) return 'unknown_model';
  if (isGone(found, now)) return 'model_gone';
  const purpose = PURPOSE[found.kind];
  const fits = purpose === undefined || requires.includes(purpose);
  return fits && requires.every((need) => found.capabilities.includes(need))
    ? undefined
    : 'missing_capability';
}

const isGone = ({ deprecated, expiresOn }: CatalogModel, now: Date) =>
  deprecated || (expiresOn !== null && expiresOn < now.toISOString().slice(0, 10));

function hash(config: object): string {
  // With sorted keys, so the order in which a tenant's settings were written does not matter.
  const json = JSON.stringify(config, (_, value: unknown) =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
  return createHash('sha256').update(json).digest('hex').slice(0, 16);
}

function freeze<T extends object>(value: T): T {
  for (const field of Object.values(value)) {
    if (field !== null && typeof field === 'object') freeze(field as object);
  }
  return Object.freeze(value);
}
