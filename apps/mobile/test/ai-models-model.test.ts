// SPDX-License-Identifier: AGPL-3.0-only
// The rules of Settings → AI models (F0.9, T0.9-07) without the screen: the chain the owner edits, what a save sends,
// which new models need the unevaluated confirmation, and how a price reads.
import {
  addFallback,
  costCompared,
  type CatalogModel,
  changeOf,
  choosePrimary,
  type Draft,
  draftOf,
  isChanged,
  layerOf,
  modelsOfFields,
  MAX_FALLBACKS,
  moveFallback,
  parseNumber,
  pickerList,
  pricePerMillion,
  problemOf,
  removeFallback,
  TRY_COST_RUNS,
  tryCostOf,
  resetOf,
  scoresOf,
  sentModels,
  setParams,
  shownId,
  type TaskConfig,
  taskKeyName,
  unevaluatedOf,
} from '../src/settings/ai-models/model';
import { aiModel, aiTask, SCORE } from './ai-models-fixtures';

const TASK = aiTask();

test('a task key names its messages', () => {
  expect(taskKeyName('agent.chat.deep')).toBe('agent_chat_deep');
});

test('[T0.9-07] the draft of a task has its chain, and nothing is the tenant own until changed', () => {
  const draft = draftOf(TASK);
  expect(draft.primary).toEqual({ id: 'google/gemini-3.8-flash', isOwn: false });
  expect(draft.fallbacks).toEqual({ ids: ['anthropic/claude-haiku-5.5'], isOwn: false });
  expect(isChanged(TASK, draft)).toBe(false);
  // A save that changes nothing would only send the task: the default stays the default.
  expect(changeOf(TASK, draft, false)).toEqual({
    task_key: 'extract.items',
    confirm_unevaluated: false,
  });
});

test('[T0.9-07] a new main model leaves the fallbacks, and the save sends only what is the tenant own', () => {
  const draft = choosePrimary(draftOf(TASK), 'anthropic/claude-haiku-5.5');
  expect(draft.primary).toEqual({ id: 'anthropic/claude-haiku-5.5', isOwn: true });
  expect(draft.fallbacks).toEqual({ ids: [], isOwn: true });
  expect(isChanged(TASK, draft)).toBe(true);
  expect(changeOf(TASK, draft, true)).toEqual({
    task_key: 'extract.items',
    primary: 'anthropic/claude-haiku-5.5',
    fallbacks: [],
    confirm_unevaluated: true,
  });
});

test('[T0.9-07] a part the tenant already owns is sent again, so a save never drops it', () => {
  const task = aiTask({
    params: { layer: 'tenant', value: { reasoning: 'low', temperature: 0.2 } },
    budget_fallback: { layer: 'tenant', model: null, without_model: 'greedy' },
  });
  const draft = addFallback(draftOf(task), 'openai/gpt-6-luna');
  expect(changeOf(task, draft, false)).toEqual({
    task_key: 'extract.items',
    fallbacks: ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'],
    params: { reasoning: 'low', temperature: 0.2 },
    budget_fallback: 'greedy',
    confirm_unevaluated: false,
  });
});

test('[T0.9-07] fallbacks: at most three, once each, reordered and removed', () => {
  let draft = draftOf(TASK);
  draft = addFallback(draft, 'google/gemini-3.8-flash');
  expect(draft.fallbacks.ids).toEqual(['anthropic/claude-haiku-5.5']);
  draft = addFallback(draft, 'a/one');
  draft = addFallback(draft, 'a/two');
  draft = addFallback(draft, 'a/three');
  expect(draft.fallbacks.ids).toHaveLength(MAX_FALLBACKS);
  expect(draft.fallbacks.ids).toEqual(['anthropic/claude-haiku-5.5', 'a/one', 'a/two']);

  draft = moveFallback(draft, 2, -1);
  expect(draft.fallbacks.ids).toEqual(['anthropic/claude-haiku-5.5', 'a/two', 'a/one']);
  draft = moveFallback(draft, 0, 1);
  expect(draft.fallbacks.ids).toEqual(['a/two', 'anthropic/claude-haiku-5.5', 'a/one']);
  // Outside the list nothing moves.
  expect(moveFallback(draft, 0, -1)).toBe(draft);
  expect(moveFallback(draft, 2, 1)).toBe(draft);

  draft = removeFallback(draft, 1);
  expect(draft.fallbacks).toEqual({ ids: ['a/two', 'a/one'], isOwn: true });
});

test('[T0.9-07] moving a fallback back to where it was is no change', () => {
  const task = aiTask({
    fallbacks: {
      layer: 'default',
      models: [
        { model_id: 'a/one', problem: null, eval_score: null },
        { model_id: 'a/two', problem: null, eval_score: null },
      ],
    },
  });
  const there = moveFallback(draftOf(task), 0, 1);
  expect(isChanged(task, there)).toBe(true);
  expect(isChanged(task, moveFallback(there, 1, -1))).toBe(false);
});

test('[T0.9-07] params: an emptied field is taken away, and the change is the tenant own', () => {
  let draft = setParams(draftOf(TASK), { temperature: 0.7, max_tokens: 900 });
  expect(draft.params).toEqual({
    value: { reasoning: 'low', temperature: 0.7, max_tokens: 900 },
    isOwn: true,
  });
  draft = setParams(draft, { temperature: undefined, reasoning: 'off' });
  expect(draft.params.value).toEqual({ reasoning: 'off', max_tokens: 900 });
});

test('[F0.9-AC3] every model a save sends without an eval score needs the confirmation, as the server checks', () => {
  const scored = aiModel({ model_id: 'a/scored', eval_score: SCORE });
  const unscored = aiModel({ model_id: 'a/unscored' });
  const scores = scoresOf(TASK, [scored, unscored]);
  const ask = (draft: Draft) => unevaluatedOf(changeOf(TASK, draft, false), scores);
  // The default chain is not sent, so nothing is checked.
  expect(ask(draftOf(TASK))).toEqual([]);
  let draft = choosePrimary(draftOf(TASK), 'a/scored');
  expect(ask(draft)).toEqual([]);
  // The fallbacks become the tenant's own, so the saved unscored one is sent and checked again.
  draft = addFallback(draft, 'a/unscored');
  expect(ask(draft)).toEqual(['anthropic/claude-haiku-5.5', 'a/unscored']);
  // A model the client knows nothing about counts as not evaluated: the server would refuse it anyway.
  expect(ask(addFallback(draft, 'a/unknown'))).toEqual([
    'anthropic/claude-haiku-5.5',
    'a/unscored',
    'a/unknown',
  ]);
});

test('[F0.9-AC3] a tenant-owned budget fallback is sent, checked and named; one without a model is not', () => {
  const task = aiTask({
    budget_fallback: {
      layer: 'tenant',
      model: { model_id: 'a/budget', problem: null, eval_score: null },
      without_model: null,
    },
  });
  const change = changeOf(task, addFallback(draftOf(task), 'a/scored'), false);
  expect(sentModels(change)).toEqual([
    { field: 'fallbacks.0', model: 'anthropic/claude-haiku-5.5' },
    { field: 'fallbacks.1', model: 'a/scored' },
    { field: 'budget_fallback', model: 'a/budget' },
  ]);
  const known = scoresOf(task, [aiModel({ model_id: 'a/scored', eval_score: SCORE })]);
  // The app had a score for haiku; the server may not.
  known.set('anthropic/claude-haiku-5.5', SCORE);
  expect(unevaluatedOf(change, known)).toEqual(['a/budget']);
  // A 409 names its fields: they map back to the models of the request that was sent.
  expect(modelsOfFields(change, ['fallbacks.0', 'budget_fallback'])).toEqual([
    'anthropic/claude-haiku-5.5',
    'a/budget',
  ]);
  // Without fields, or with ones the request did not have, every model sent is named.
  expect(modelsOfFields(change, undefined)).toEqual([
    'anthropic/claude-haiku-5.5',
    'a/scored',
    'a/budget',
  ]);
  expect(modelsOfFields(change, ['primary'])).toHaveLength(3);
  const greedy = aiTask({
    budget_fallback: { layer: 'tenant', model: null, without_model: 'greedy' },
  });
  expect(sentModels(changeOf(greedy, draftOf(greedy), false))).toEqual([]);
});

test('Reset to default sends only the task', () => {
  expect(resetOf(TASK)).toEqual({ task_key: 'extract.items', confirm_unevaluated: false });
});

test('[T0.9-07] the row badge: the tenant own wins over the server, the server over the default', () => {
  expect(layerOf(TASK)).toBe('default');
  expect(layerOf(aiTask({ primary: { ...TASK.primary, layer: 'env' } }))).toBe('env');
  expect(
    layerOf(
      aiTask({
        primary: { ...TASK.primary, layer: 'env' },
        params: { ...TASK.params, layer: 'tenant' },
      }),
    ),
  ).toBe('tenant');
});

test('[T0.9-07] a model the run skips is the problem of the row; else a default chain in use', () => {
  expect(problemOf(TASK)).toBeUndefined();
  const gone: TaskConfig = aiTask({
    primary: {
      layer: 'tenant',
      model: { model_id: 'a/gone', problem: 'model_gone', eval_score: null },
    },
    problems: [{ kind: 'model_skipped', model: 'a/gone' }],
  });
  expect(problemOf(gone)).toBe('model_gone');
  expect(problemOf(aiTask({ problems: [{ kind: 'default_chain_used' }] }))).toBe('default_chain');
});

test('speech tasks show the way a model is reached', () => {
  const speech = { requires: ['audio_out' as const] };
  expect(shownId(speech, 'google/gemini-3.8-flash-lite-tts')).toBe(
    'openrouter:google/gemini-3.8-flash-lite-tts',
  );
  expect(shownId(speech, 'elevenlabs:eleven-v4')).toBe('elevenlabs:eleven-v4');
  expect(shownId(TASK, 'google/gemini-3.8-flash')).toBe('google/gemini-3.8-flash');
});

test('[T0.9-07] price per million tokens from OpenRouter per-token text; speech has none', () => {
  expect(
    pricePerMillion(aiModel({ price: { prompt: '0.0000008', completion: '0.00000412' } })),
  ).toEqual({ input: 0.8, output: 4.12 });
  expect(pricePerMillion(aiModel({ price: { prompt: 'n/a', completion: '1' } }))).toBeUndefined();
  expect(pricePerMillion(aiModel({ kind: 'speech' }))).toBeUndefined();
});

test('[T0.9-07] the picker: typed words narrow it, scored models first, then the cheapest', () => {
  const models: CatalogModel[] = [
    aiModel({ model_id: 'b/costly', price: { prompt: '0.00001', completion: '0.00001' } }),
    aiModel({ model_id: 'a/cheap', price: { prompt: '0.0000001', completion: '0.0000001' } }),
    aiModel({ model_id: 'c/scored', eval_score: SCORE }),
  ];
  expect(pickerList(models, '').map(({ model_id }) => model_id)).toEqual([
    'c/scored',
    'a/cheap',
    'b/costly',
  ]);
  expect(pickerList(models, ' CHEAP ').map(({ model_id }) => model_id)).toEqual(['a/cheap']);
});

test('numbers typed in either digits', () => {
  expect(parseNumber('')).toBeUndefined();
  expect(parseNumber(' 0.7 ')).toBe(0.7);
  expect(parseNumber('٠٫٥')).toBe(0.5);
  expect(parseNumber('١٢٠٠')).toBe(1200);
  expect(parseNumber('-1')).toBeNaN();
  expect(parseNumber('abc')).toBeNaN();
});

describe('"Try this model" (T0.9-08)', () => {
  const done = (list_cost_usd: number | null) => ({ status: 'done' as const, list_cost_usd });

  test('a run costs fractions of a cent, so it reads per thousand runs', () => {
    expect(TRY_COST_RUNS).toBe(1000);
    expect(tryCostOf({ cost_usd: 0.0009 })).toBeCloseTo(0.9);
    expect(tryCostOf({ cost_usd: null })).toBeUndefined();
  });

  test('compares the list cost of the tried model with the current one, within 5 %', () => {
    expect(costCompared(done(0.001), done(0.0005))).toBe('cheaper');
    expect(costCompared(done(0.001), done(0.00104))).toBe('same');
    expect(costCompared(done(0.001), done(0.003))).toBe('dearer');
  });

  test('says nothing without two known costs of runs that answered', () => {
    expect(costCompared(done(null), done(0.001))).toBeUndefined();
    expect(costCompared(done(0.001), { status: 'failed', list_cost_usd: 0.0002 })).toBeUndefined();
    expect(costCompared(done(0), done(0.001))).toBeUndefined();
  });
});
