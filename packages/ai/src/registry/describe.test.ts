// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import { TASKS } from './defaults.js';
import { checkOverride, type DescribeOptions, describeTask, missingDefaults } from './describe.js';
import { evalScoresOf, readEvalScores } from './scores.js';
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
const catalog = new Map([
  ...[primary, ...fallbacks, budgetFallback, 'x/new', 'x/other'].map((id) => model(id)),
  model('x/plain', { capabilities: [] }),
  model('x/gone', { deprecated: true }),
]);
const SCORE = { score: 81.5, floorsMet: true, evaluatedAt: '2026-12-01' };
const scores = evalScoresOf({ scores: { 'extract.items': { [primary]: SCORE, 'x/new': SCORE } } });
const options: DescribeOptions = { catalog, now: new Date('2026-12-20T12:00:00Z'), scores };

describe('describeTask', () => {
  test('without changes every part comes from the defaults, with the eval score of each model', () => {
    const view = describeTask('extract.items', {}, options);
    expect(view).toMatchObject({
      key: 'extract.items',
      requires: TASKS['extract.items'].requires,
      promptVersion: '4',
      tenant: {},
      primary: { layer: 'default', model: { id: primary, problem: null, evalScore: SCORE } },
      fallbacks: { layer: 'default' },
      budgetFallback: { layer: 'default', model: { id: budgetFallback, problem: null } },
      params: { layer: 'default', value: TASKS['extract.items'].params },
      problems: [],
    });
    expect(view.fallbacks.models.map(({ id, evalScore }) => [id, evalScore])).toEqual(
      fallbacks.map((id) => [id, undefined]),
    );
    expect(view.resolved.models).toEqual([primary, ...fallbacks]);
  });

  test('each field names the layer that set it, and a bad model carries its problem', () => {
    const view = describeTask(
      'extract.items',
      {
        env: { fallbacks: ['x/other'], params: { reasoning: 'low' } },
        tenant: { primary: 'x/gone', budgetFallback: 'greedy' },
      },
      options,
    );
    expect(view.primary).toEqual({
      layer: 'tenant',
      model: { id: 'x/gone', problem: 'model_gone', evalScore: undefined },
    });
    expect(view.fallbacks).toMatchObject({ layer: 'env', models: [{ id: 'x/other' }] });
    expect(view.budgetFallback).toEqual({ layer: 'tenant', model: { id: 'greedy' } });
    expect(view.params).toMatchObject({ layer: 'env', value: { reasoning: 'low' } });
    expect(view.tenant).toEqual({ primary: 'x/gone', budgetFallback: 'greedy' });
    // What runs: the ended model is left out.
    expect(view.resolved.models).toEqual(['x/other']);
    expect(view.problems).toContainEqual({
      kind: 'model_skipped',
      model: 'x/gone',
      reason: 'model_gone',
    });
  });
});

describe('checkOverride', () => {
  test('[F0.9-AC2] a model without a required capability is a capability issue', () => {
    expect(checkOverride('extract.items', { primary: 'x/plain' }, options).issues).toEqual([
      { field: 'primary', kind: 'capability' },
    ]);
  });

  test('unknown and ended models, repeats and a token limit above the task are refused by field', () => {
    const { issues } = checkOverride(
      'extract.items',
      {
        primary: 'x/new',
        fallbacks: ['x/unknown', 'x/gone', 'x/new'],
        budgetFallback: 'x/plain',
        params: { max_tokens: TASKS['extract.items'].budget.maxOutputTokens + 1 },
      },
      options,
    );
    expect(issues).toEqual([
      { field: 'fallbacks.0', kind: 'unavailable' },
      { field: 'fallbacks.1', kind: 'unavailable' },
      { field: 'budgetFallback', kind: 'capability' },
      { field: 'fallbacks.2', kind: 'duplicate' },
      { field: 'params.max_tokens', kind: 'budget' },
    ]);
  });

  test('a direct speech provider fits only a speech task, and only once it is set up', () => {
    expect(checkOverride('extract.items', { primary: 'azure:ar-EG' }, options).issues).toEqual([
      { field: 'primary', kind: 'capability' },
    ]);
    expect(checkOverride('stt.transcribe', { primary: 'azure:ar-EG' }, options).issues).toEqual([
      { field: 'primary', kind: 'unavailable' },
    ]);
  });

  test('[F0.9-AC3] lists the models without an eval result, and words without a model are no model', () => {
    const check = checkOverride(
      'extract.items',
      { primary: 'x/new', fallbacks: ['x/other', primary], budgetFallback: 'pause' },
      options,
    );
    expect(check).toEqual({
      issues: [],
      unevaluated: [{ field: 'fallbacks.0', model: 'x/other' }],
    });
    expect(checkOverride('extract.items', {}, options)).toEqual({ issues: [], unevaluated: [] });
  });
});

describe('missingDefaults', () => {
  test('the snapshot of the release has every default model', () => {
    const { takenAt, models } = readSnapshot();
    const snapshot = new Map(models.map((one) => [one.id, one]));
    expect(missingDefaults({ catalog: snapshot, now: new Date(takenAt) })).toEqual([]);
  });

  test('a default model that is gone or cannot do its task is reported once per task', () => {
    const { takenAt, models } = readSnapshot();
    const snapshot = new Map(models.map((one) => [one.id, one]));
    const gone = snapshot.get(primary);
    if (!gone) throw new Error('the primary is missing from the snapshot');
    snapshot.set(primary, { ...gone, deprecated: true });
    const missing = missingDefaults({ catalog: snapshot, now: new Date(takenAt) });
    expect(missing).toContainEqual({
      task: 'extract.items',
      model: primary,
      problem: 'model_gone',
    });
    expect(missing.every(({ model }) => model === primary)).toBe(true);
  });
});

describe('eval scores', () => {
  test('the file of the release fits its schema', () => {
    expect(() => readEvalScores()).not.toThrow();
  });

  test('a file with an unknown task or a score above 100 stops the start', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scores-'));
    const write = (content: unknown) => {
      const file = join(dir, 'scores.json');
      writeFileSync(file, JSON.stringify(content));
      return file;
    };
    expect(() => readEvalScores(write({ scores: { 'no.task': { 'x/new': SCORE } } }))).toThrow();
    expect(() =>
      readEvalScores(write({ scores: { 'extract.items': { 'x/new': { ...SCORE, score: 101 } } } })),
    ).toThrow();
    const read = readEvalScores(write({ scores: { 'extract.items': { 'x/new': SCORE } } }));
    expect(read('extract.items', 'x/new')).toEqual(SCORE);
    expect(read('extract.items', 'x/other')).toBeUndefined();
    expect(read('text.cleanup', 'x/new')).toBeUndefined();
  });
});
