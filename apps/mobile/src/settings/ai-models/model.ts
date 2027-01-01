// SPDX-License-Identifier: AGPL-3.0-only
// The rules of Settings → AI models (F0.9, T0.9-07; 03-ai §1.7) without React: what a task's chain is made of, what the
// owner changed, what a save sends, and how a model's price and context read. The screen only shows them.
import type { components } from '@dawwen/api-client';

export type TaskConfig = components['schemas']['AiTaskConfig_Output'];
export type TaskKey = TaskConfig['task_key'];
export type CatalogModel = components['schemas']['AiModel_Output'];
export type ModelState = components['schemas']['AiModelState_Output'];
export type EvalScore = components['schemas']['AiEvalScore_Output'];
export type Layer = TaskConfig['primary']['layer'];
export type Params = components['schemas']['AiParams_Output'];
export type Reasoning = Params['reasoning'];
export type Change = components['schemas']['AiTaskConfigChange'];
export type Capability = TaskConfig['requires'][number];
export type ModelProblem = NonNullable<ModelState['problem']>;
export type TrySample = components['schemas']['AiSample_Output'];
export type TryResult = components['schemas']['AiTryResult_Output'];
export type TryRun = TryResult['current'];

/** As `REASONING` of packages/ai, which the app does not import (it reads the database on the server). */
export const REASONING_LEVELS = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
] as const satisfies readonly Reasoning[];

/** Primary plus at most three (03-ai §1.5). */
export const MAX_FALLBACKS = 3;
/** As `paramsSchema` of packages/ai. */
export const TEMPERATURE_MAX = 2;

/** `extract.items` → `extract_items`, as a type too. */
type Snake<Key extends string> = Key extends `${infer Head}.${infer Rest}`
  ? `${Head}_${Snake<Rest>}`
  : Key;

/** The last part of the message keys of a task's label and purpose: `ai_models.task.extract_items`. */
export const taskKeyName = <Key extends TaskKey>(key: Key) =>
  key.replaceAll('.', '_') as Snake<Key>;

/** Message keys are lower case: `L0` → `l0`. */
export const latencyKey = (latency: TaskConfig['latency']) =>
  latency.toLowerCase() as Lowercase<TaskConfig['latency']>;

/** Speech goes through OpenRouter or a direct provider, so its ids name the way (F0.9 Behavior). */
export const isSpeechTask = (task: Pick<TaskConfig, 'requires'>) =>
  task.requires.includes('audio_in') || task.requires.includes('audio_out');

/** Text to speech: the picker shows the voice cost rule (D-105). */
export const isVoiceTask = (task: Pick<TaskConfig, 'requires'>) =>
  task.requires.includes('audio_out');

/** `openrouter:google/…` for speech tasks; a direct provider's id already has its prefix. */
export function shownId(task: Pick<TaskConfig, 'requires'>, id: string): string {
  if (!isSpeechTask(task) || /^[a-z0-9-]+:/.test(id)) return id;
  return `openrouter:${id}`;
}

/** What the owner edits of one task. Each part knows whether it is the tenant's own (`isOwn`), so a save sends only those. */
export interface Draft {
  primary: { id: string; isOwn: boolean };
  fallbacks: { ids: string[]; isOwn: boolean };
  params: { value: Params; isOwn: boolean };
  /** Not edited here; kept as the tenant had it. */
  budgetFallback: { id: string; isOwn: boolean };
}

export function draftOf(task: TaskConfig): Draft {
  const budget = task.budget_fallback;
  return {
    primary: { id: task.primary.model.model_id, isOwn: task.primary.layer === 'tenant' },
    fallbacks: {
      ids: task.fallbacks.models.map(({ model_id }) => model_id),
      isOwn: task.fallbacks.layer === 'tenant',
    },
    params: { value: { ...task.params.value }, isOwn: task.params.layer === 'tenant' },
    budgetFallback: {
      id: budget.model?.model_id ?? budget.without_model ?? task.defaults.budget_fallback,
      isOwn: budget.layer === 'tenant',
    },
  };
}

export const choosePrimary = (draft: Draft, id: string): Draft => ({
  ...draft,
  primary: { id, isOwn: true },
  // A model is in the chain once.
  fallbacks: withFallbacks(
    draft,
    draft.fallbacks.ids.filter((one) => one !== id),
  ),
});

export function addFallback(draft: Draft, id: string): Draft {
  if (draft.primary.id === id || draft.fallbacks.ids.includes(id)) return draft;
  if (draft.fallbacks.ids.length >= MAX_FALLBACKS) return draft;
  return { ...draft, fallbacks: withFallbacks(draft, [...draft.fallbacks.ids, id]) };
}

export const removeFallback = (draft: Draft, index: number): Draft => ({
  ...draft,
  fallbacks: withFallbacks(
    draft,
    draft.fallbacks.ids.filter((_, at) => at !== index),
  ),
});

/** `by` -1 moves it earlier in the chain, 1 later. Outside the list nothing changes. */
export function moveFallback(draft: Draft, index: number, by: -1 | 1): Draft {
  const ids = [...draft.fallbacks.ids];
  const to = index + by;
  const [moved] = ids.splice(index, 1);
  if (moved === undefined || to < 0 || to > ids.length) return draft;
  ids.splice(to, 0, moved);
  return { ...draft, fallbacks: withFallbacks(draft, ids) };
}

const withFallbacks = (draft: Draft, ids: string[]): Draft['fallbacks'] =>
  sameList(ids, draft.fallbacks.ids) ? draft.fallbacks : { ids, isOwn: true };

/** An undefined value takes the field away: the task's limit or the model's default holds again. */
export const setParams = (
  draft: Draft,
  patch: { [Field in keyof Params]?: Params[Field] | undefined },
): Draft => ({
  ...draft,
  params: { value: dropUndefined({ ...draft.params.value, ...patch }), isOwn: true },
});

/** Whether the draft differs from what the server has. */
export function isChanged(task: TaskConfig, draft: Draft): boolean {
  const saved = draftOf(task);
  return (
    draft.primary.id !== saved.primary.id ||
    !sameList(draft.fallbacks.ids, saved.fallbacks.ids) ||
    !sameParams(draft.params.value, saved.params.value)
  );
}

/**
 * The body of `PUT /v1/ai/config`. It replaces the tenant's layer of the task, so every part that is the tenant's own is
 * sent again, and a part left out takes the default (or the server's environment) again.
 */
export function changeOf(task: TaskConfig, draft: Draft, confirmUnevaluated: boolean): Change {
  const { primary, fallbacks, params, budgetFallback } = draft;
  return {
    task_key: task.task_key,
    ...(primary.isOwn && { primary: primary.id }),
    ...(fallbacks.isOwn && { fallbacks: fallbacks.ids }),
    ...(params.isOwn && { params: params.value }),
    ...(budgetFallback.isOwn && { budget_fallback: budgetFallback.id }),
    confirm_unevaluated: confirmUnevaluated,
  };
}

/** `Reset to default`: only the task, so every part takes the default again. */
export const resetOf = (task: Pick<TaskConfig, 'task_key'>): Change => ({
  task_key: task.task_key,
  confirm_unevaluated: false,
});

/** Instead of a model, a budget fallback may be plain code, a fixed text or a pause (03-ai §1.2). */
const WITHOUT_MODEL: readonly string[] = ['greedy', 'template', 'pause'];

/**
 * Every model a change sends, by the field the server names it with in a refusal: `primary`, `fallbacks.0`, …,
 * `budget_fallback`. The server checks each of them again on every save, also the ones saved before.
 */
export function sentModels(change: Change): { field: string; model: string }[] {
  const sent: { field: string; model: string }[] = [];
  if (change.primary) sent.push({ field: 'primary', model: change.primary });
  change.fallbacks?.forEach((model, index) => {
    sent.push({ field: `fallbacks.${String(index)}`, model });
  });
  const budget = change.budget_fallback;
  if (budget && !WITHOUT_MODEL.includes(budget))
    sent.push({ field: 'budget_fallback', model: budget });
  return sent;
}

const unique = (ids: readonly string[]) => [...new Set(ids)];

/**
 * The models of a change without an eval result for the task, as far as the client knows (F0.9 AC 3), so the owner is
 * asked before the server would refuse with 409 `E_MODEL_UNEVALUATED`. `known` holds the states of the saved chain and
 * the picker's list; a model missing from it counts as not evaluated, as the server would find.
 */
export const unevaluatedOf = (
  change: Change,
  known: ReadonlyMap<string, EvalScore | null>,
): string[] =>
  unique(
    sentModels(change)
      .filter(({ model }) => (known.get(model) ?? null) === null)
      .map(({ model }) => model),
  );

/** The models a 409 names by its `fields`. Without fields, every model the change sent. */
export function modelsOfFields(change: Change, fields: readonly string[] | undefined): string[] {
  const sent = sentModels(change);
  const named = fields?.length ? sent.filter(({ field }) => fields.includes(field)) : sent;
  return unique((named.length > 0 ? named : sent).map(({ model }) => model));
}

/** Every eval score the client has for the task, by model. */
export function scoresOf(
  task: TaskConfig,
  models: readonly CatalogModel[] | undefined,
): Map<string, EvalScore | null> {
  const scores = new Map<string, EvalScore | null>();
  const budget = task.budget_fallback.model;
  for (const state of [task.primary.model, ...task.fallbacks.models, ...(budget ? [budget] : [])])
    scores.set(state.model_id, state.eval_score);
  // The picker's list was read later than the chain, so its scores win.
  for (const model of models ?? []) scores.set(model.model_id, model.eval_score);
  return scores;
}

/** The chain's worst problem, for the task list: a model the run skips is shown in red. */
export function problemOf(task: TaskConfig): ModelProblem | 'default_chain' | undefined {
  const states = [task.primary.model, ...task.fallbacks.models];
  const skipped = states.find((state) => state.problem !== null)?.problem;
  if (skipped) return skipped;
  return task.problems.some((problem) => problem.kind !== 'model_skipped')
    ? 'default_chain'
    : undefined;
}

/** The layer the owner sees on the task's row: the tenant's own when any part is. */
export function layerOf(task: TaskConfig): Layer {
  const layers = [task.primary.layer, task.fallbacks.layer, task.params.layer];
  if (layers.includes('tenant')) return 'tenant';
  if (layers.includes('env')) return 'env';
  return 'default';
}

/** USD per one million tokens in and out, for models that OpenRouter prices per token. */
export function pricePerMillion(model: Pick<CatalogModel, 'kind' | 'price'>):
  | {
      input: number;
      output: number;
    }
  | undefined {
  // Speech has another unit per model (03-ai §1.5): its cost is taken from each answer.
  if (model.kind === 'speech' || model.kind === 'transcription') return undefined;
  const input = perMillion(model.price.prompt);
  const output = perMillion(model.price.completion);
  if (input === undefined || output === undefined) return undefined;
  return { input, output };
}

const perMillion = (value: unknown) => {
  const amount = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
  // Rounded to a millionth of a dollar, so 0.0000008 × 1,000,000 is 0.8 and not 0.7999999.
  return Number.isFinite(amount) && amount >= 0
    ? Math.round(amount * 1_000_000 * 1_000_000) / 1_000_000
    : undefined;
};

/** Thousands of tokens, rounded: 1,048,576 → 1049. */
export const contextThousands = (length: number) => Math.round(length / 1000);

/**
 * The picker's list: models that fit and match what the owner typed, those with the best eval score first, then the
 * cheapest. The server already left out what the task cannot use.
 */
export function pickerList(models: readonly CatalogModel[], query: string): CatalogModel[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const price = (model: CatalogModel) => {
    const per = pricePerMillion(model);
    return per ? per.input + per.output : Number.POSITIVE_INFINITY;
  };
  return models
    .filter((model) => words.every((word) => model.model_id.toLowerCase().includes(word)))
    .toSorted(
      (a, b) =>
        (b.eval_score?.score ?? -1) - (a.eval_score?.score ?? -1) ||
        price(a) - price(b) ||
        (a.model_id < b.model_id ? -1 : 1),
    );
}

/** A number typed into a field, or undefined when it is empty; NaN when it is not a number. */
export function parseNumber(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  // Arabic-Indic digits and the Arabic decimal mark are typed too.
  const western = trimmed
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace('٫', '.');
  return /^\d+(?:\.\d+)?$/.test(western) ? Number(western) : Number.NaN;
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, at) => id === b[at]);

const sameParams = (a: Params, b: Params) =>
  a.reasoning === b.reasoning && a.temperature === b.temperature && a.max_tokens === b.max_tokens;

function dropUndefined(params: {
  [Field in keyof Params]?: Params[Field] | undefined;
}): Params {
  const { reasoning = 'off', temperature, max_tokens } = params;
  return {
    reasoning,
    ...(temperature !== undefined && { temperature }),
    ...(max_tokens !== undefined && { max_tokens }),
  };
}

/** Runs of one try cost fractions of a cent, so the view says what a thousand of them would cost. */
export const TRY_COST_RUNS = 1000;

/** USD for `TRY_COST_RUNS` runs like this one; undefined when the cost is not known. */
export function tryCostOf(run: Pick<TryRun, 'cost_usd'>): number | undefined {
  return run.cost_usd === null ? undefined : run.cost_usd * TRY_COST_RUNS;
}

/**
 * How the tried model compares with the current one, when both answered: `cheaper`, `same` or `dearer`, within 5 %. It
 * compares the list cost of all the requests of each run (repairs included, no discount for a cached prompt), so a model
 * is not made to look cheap by a cache the other side did not have.
 */
export function costCompared(
  current: Pick<TryRun, 'list_cost_usd' | 'status'>,
  tried: Pick<TryRun, 'list_cost_usd' | 'status'>,
): 'cheaper' | 'same' | 'dearer' | undefined {
  if (current.status !== 'done' || tried.status !== 'done') return undefined;
  if (current.list_cost_usd === null || tried.list_cost_usd === null || current.list_cost_usd <= 0)
    return undefined;
  const ratio = tried.list_cost_usd / current.list_cost_usd;
  if (ratio < 0.95) return 'cheaper';
  return ratio > 1.05 ? 'dearer' : 'same';
}
