// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import type { CatalogModel, Params, Reasoning } from '../registry/types.js';
import { legsOf } from './request.js';

const model = (
  id: string,
  reasoning: CatalogModel['reasoning'],
  capabilities: CatalogModel['capabilities'] = [],
) => [id, { id, reasoning, capabilities } as CatalogModel] as const;
const catalog = new Map([
  model('plain', null),
  model('free', { mandatory: false, efforts: ['high', 'low'] }, ['temperature']),
  model('free2', { mandatory: false, efforts: ['medium', 'low'] }),
  model('must', { mandatory: true, efforts: ['high', 'medium', 'low'] }),
  model('any', { mandatory: true, efforts: null }),
  model('mustNoLevels', { mandatory: true, efforts: [] }),
  model('noLevels', { mandatory: false, efforts: [] }),
]);
const legs = (models: string[], params: Params) => legsOf(models, params, catalog);

test.each<[string, Reasoning, object | undefined]>([
  ['plain', 'high', undefined],
  ['free', 'off', { effort: 'none' }],
  ['free', 'minimal', { effort: 'low' }],
  ['free', 'medium', { effort: 'high' }],
  ['free2', 'high', { effort: 'medium' }],
  ['must', 'off', { effort: 'low' }],
  ['any', 'off', { effort: 'minimal' }],
  ['mustNoLevels', 'off', undefined],
  ['noLevels', 'off', { effort: 'none' }],
  ['noLevels', 'low', { enabled: true }],
  ['unknown', 'low', undefined],
])('%s with the reasoning %s', (id, reasoning, expected) => {
  expect(legs([id], { reasoning })[0]?.reasoning).toEqual(expected);
});

test('only neighbours with the same settings share a request', () => {
  const models = (params: Params) =>
    legs(['free', 'free2', 'must', 'free'], params).map((leg) => leg.models);
  expect(models({ reasoning: 'off' })).toEqual([['free', 'free2'], ['must'], ['free']]);
  // OpenRouter takes three models in one request.
  expect(models({ reasoning: 'low' })).toEqual([['free', 'free2', 'must'], ['free']]);
  // Only one of them accepts a temperature.
  expect(models({ reasoning: 'low', temperature: 0.2 })).toEqual([
    ['free'],
    ['free2', 'must'],
    ['free'],
  ]);
});
