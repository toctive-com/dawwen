// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { TASKS } from './defaults.js';
import { type Layers, type ResolveOptions, resolveTask } from './resolve.js';
import { acceptOverride } from './tenant.js';
import type { CatalogModel } from './types.js';

const model = (id: string, more: Partial<CatalogModel> = {}): [string, CatalogModel] => [
  id,
  {
    id,
    kind: 'chat',
    path: 'chat',
    capabilities: ['structured', 'tools'],
    price: {},
    reasoning: null,
    contextLength: 1000,
    dims: null,
    hasBatch: false,
    hasZdr: false,
    expiresOn: null,
    deprecated: false,
    ...more,
  },
];
const { primary, fallbacks, budgetFallback } = TASKS['extract.items'].chain;
const defaults = [primary, ...fallbacks];
const catalog = new Map([
  ...[...defaults, 'x/new', 'x/other'].map((id) => model(id)),
  model('x/plain', { capabilities: [] }),
  model('x/gone', { deprecated: true }),
  model('x/ends', { expiresOn: '2026-12-20' }),
  model('x/listens', { kind: 'transcription', capabilities: ['audio_in'] }),
  model('x/hears', { capabilities: ['audio_in'] }),
]);
const options: ResolveOptions = { catalog, now: new Date('2026-12-20T23:00:00Z') };
const resolve = (layers: Layers = {}, more: Partial<ResolveOptions> = {}) =>
  resolveTask('extract.items', layers, { ...options, ...more });
const skipped = (id: string, reason: string) => ({ kind: 'model_skipped', model: id, reason });

describe('the layers', () => {
  test('without changes the defaults run', () => {
    const { task, problems } = resolve();
    expect(problems).toEqual([]);
    expect(task).toMatchObject({
      key: 'extract.items',
      enabled: true,
      models: defaults,
      budgetFallback,
      params: { reasoning: 'minimal' },
      promptVersion: '4',
      maxOutputTokens: 2500,
      maxCostUsd: 0.03,
      overrideSource: null,
    });
  });

  test('a higher layer wins field by field, also inside the params', () => {
    const { task } = resolve({
      env: { primary: 'x/new', params: { temperature: 0.2, reasoning: 'low' }, maxCostUsd: 0.1 },
      tenant: { primary: 'x/other', params: { reasoning: 'off', max_tokens: 900 } },
      request: { source: 'eval', override: { promptVersion: '5', primary: undefined } },
    });
    expect(task).toMatchObject({
      models: ['x/other', ...fallbacks],
      params: { temperature: 0.2, reasoning: 'off', max_tokens: 900 },
      maxOutputTokens: 900,
      maxCostUsd: 0.1,
      promptVersion: '5',
      overrideSource: 'eval',
    });
  });

  test('the request wins over the tenant, and the tenant over the server', () => {
    const layer = (name: string) => ({ promptVersion: name, routing: { only: [name] } });
    const env = layer('env');
    const tenant = layer('tenant');
    const request = { source: 'settings_try', override: layer('request') } as const;
    expect(resolve({ env, tenant, request }).task).toMatchObject(layer('request'));
    expect(resolve({ env, tenant }).task).toMatchObject(tenant);
    expect(resolve({ env }).task).toMatchObject(env);
  });

  test('the last turn of a review has its own params, with the same changes', () => {
    const tenant = { params: { temperature: 0.3 } };
    const { task } = resolveTask('review.weekly', { tenant }, options);
    expect(task.params).toEqual({ reasoning: 'low', temperature: 0.3 });
    expect(task.commitParams).toEqual({ reasoning: 'medium', temperature: 0.3 });
    expect(resolve().task).not.toHaveProperty('commitParams');
  });

  test('a fallback that becomes the first model is tried once', () => {
    const [first = ''] = fallbacks;
    const { task } = resolve({ tenant: { primary: first } });
    expect(task.models).toEqual(fallbacks);
  });

  test('a task can be turned off, and its fallback for the budget changed', () => {
    const { task } = resolve({ tenant: { enabled: false, budgetFallback: 'pause' } });
    expect(task).toMatchObject({ enabled: false, budgetFallback: 'pause' });
  });
});

describe('the check against the catalog', () => {
  test.each([
    ['x/unknown', 'unknown_model'],
    ['x/gone', 'model_gone'],
    ['x/plain', 'missing_capability'],
    ['azure:ar-EG', 'only_for_speech'],
  ])('%s is left out: %s', (id, reason) => {
    const { task, problems } = resolve({ tenant: { primary: id, budgetFallback: id } });
    expect(task.models).toEqual(fallbacks);
    expect(task.budgetFallback).toBe(budgetFallback);
    expect(problems).toEqual([skipped(id, reason)]);
  });

  test('a model with an announced end runs until that day is over', () => {
    const tenant = { primary: 'x/ends' };
    expect(resolve({ tenant }).task.models[0]).toBe('x/ends');
    const later = resolve({ tenant }, { now: new Date('2026-12-21T00:00:00Z') });
    expect(later.problems).toEqual([skipped('x/ends', 'model_gone')]);
  });

  test('when nothing is left, the default chain runs', () => {
    const { task, problems } = resolve({ tenant: { primary: 'x/gone', fallbacks: ['x/plain'] } });
    expect(task.models).toEqual(defaults);
    expect(problems.at(-1)).toEqual({ kind: 'default_chain_used' });
  });

  test('an empty catalog does not stop the task', () => {
    const { task, problems } = resolve({}, { catalog: new Map() });
    expect(task.models).toEqual(defaults);
    expect(task.budgetFallback).toBe(budgetFallback);
    expect(problems).toEqual([
      ...defaults.map((id) => skipped(id, 'unknown_model')),
      { kind: 'default_chain_used' },
      { kind: 'default_chain_unchecked' },
    ]);
  });

  test('for speech, also models that only listen and providers that are set up', () => {
    const tenant = { primary: 'azure:ar-EG', fallbacks: ['x/listens', 'x/hears'] };
    const speech = (hasDirect?: ResolveOptions['hasDirect']) =>
      resolveTask('stt.transcribe', { tenant }, { ...options, ...(hasDirect && { hasDirect }) });
    expect(speech((provider) => provider === 'azure').task.models).toEqual([
      'azure:ar-EG',
      'x/listens',
      'x/hears',
    ]);
    expect(speech().task.models).toEqual(['x/listens', 'x/hears']);
    expect(speech().problems[0]).toEqual(skipped('azure:ar-EG', 'provider_not_set_up'));
  });

  test('a model that only listens does not answer with text', () => {
    const tenant = { primary: 'x/listens' };
    const { problems } = resolveTask('letter.monthly', { tenant }, options);
    expect(problems).toContainEqual(skipped('x/listens', 'missing_capability'));
  });
});

describe('the hash of the configuration', () => {
  const hash = (tenant: Layers['tenant']) => resolve({ tenant }).task.configHash;

  test('is the same for the same configuration, whoever set it and in whatever order', () => {
    const same = hash({ params: { temperature: 1, reasoning: 'low' } });
    expect(same).toMatch(/^[0-9a-f]{16}$/);
    expect(hash({ params: { reasoning: 'low', temperature: 1 } })).toBe(same);
    const request = { source: 'eval', override: { params: { reasoning: 'low', temperature: 1 } } };
    expect(resolve({ request } as Layers).task.configHash).toBe(same);
  });

  test('changes with the models and the params', () => {
    const hashes = [
      hash({}),
      hash({ primary: 'x/new' }),
      hash({ fallbacks: fallbacks.toReversed() }),
      hash({ params: { reasoning: 'high' } }),
      hash({ promptVersion: '9' }),
      hash({ budgetFallback: 'pause' }),
      hash({ routing: { sort: 'price' } }),
    ];
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});

test('the result cannot be changed, and what it came from stays as it is', () => {
  const tenant = { params: { temperature: 1 }, routing: { only: ['azure'] } };
  const { task } = resolve({ tenant });
  expect(Object.isFrozen(tenant.routing)).toBe(false);
  expect(Object.isFrozen(tenant.routing.only)).toBe(false);
  expect(() => {
    (task.params as { temperature: number }).temperature = 2;
  }).toThrow(TypeError);
  expect(() => (task.models as string[]).push('x')).toThrow(TypeError);
  expect(TASKS['extract.items'].params).toEqual({ reasoning: 'minimal' });
});

test('settings that this version does not accept are ignored one by one', () => {
  const fields = {
    primary: 'openrouter:x/new',
    fallbacks: ['a/1', 'a/2', 'a/3', 'a/4'],
    budgetFallback: null,
    params: { reasoning: 'off', data_collection: 'allow' },
    routing: { zdr: false },
    promptVersion: null,
    maxCostUsd: 0.5,
    enabled: true,
  };
  expect(acceptOverride(fields)).toEqual({
    override: { primary: 'x/new', maxCostUsd: 0.5, enabled: true },
    ignored: ['fallbacks', 'params', 'routing'],
  });
});
