// SPDX-License-Identifier: AGPL-3.0-only
// The defaults against the catalog of this release. After `pnpm ai:catalog` this shows which defaults must change.
import { describe, expect, test } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import { TASK_KEYS, TASKS } from './defaults.js';
import { overrideSchema } from './override.js';
import { whyNot } from './resolve.js';
import { type CatalogModel, type TaskDef, WITHOUT_MODEL } from './types.js';

const { takenAt, models } = readSnapshot();
const catalog = new Map(models.map((model) => [model.id, model]));
const options = { catalog, now: new Date(takenAt) };

/** The most a call can cost, also with the higher price of a long prompt. Undefined for speech: its unit is unknown. */
function highestCost({ kind, price }: CatalogModel, { budget }: TaskDef): number | undefined {
  if (kind !== 'chat') return undefined;
  const tiers = (price['overrides'] ?? []) as Record<string, unknown>[];
  const tier = tiers.findLast((t) => Number(t['min_prompt_tokens']) <= budget.maxInputTokens);
  const { prompt, completion } = { ...price, ...tier };
  return budget.maxInputTokens * Number(prompt) + budget.maxOutputTokens * Number(completion);
}

describe.each(TASK_KEYS)('%s', (key) => {
  const def: TaskDef = TASKS[key];
  const { primary, fallbacks, budgetFallback } = def.chain;
  const chain = [...new Set([primary, ...fallbacks, budgetFallback])].filter(
    (model) => !WITHOUT_MODEL.some((name) => name === model),
  );

  test.each(chain)('%s can do it, stays available and fits the cost limit', (id) => {
    expect(whyNot(def, id, options)).toBeUndefined();
    const model = catalog.get(id);
    expect(model?.expiresOn, 'its end is announced').toBeNull();
    const cost = model && highestCost(model, def);
    if (cost !== undefined) expect(cost).toBeLessThanOrEqual(def.budget.maxCostUsd + 1e-9);
    if (model?.contextLength && model.kind === 'chat') {
      expect(model.contextLength).toBeGreaterThan(
        def.budget.maxInputTokens + def.budget.maxOutputTokens,
      );
    }
  });

  test('is a valid definition', () => {
    const { params, promptVersion, budget } = def;
    overrideSchema.parse({ primary, fallbacks, budgetFallback, params, promptVersion });
    expect(budget.maxCostUsd).toBeGreaterThan(0);
    expect(new Set([primary, ...fallbacks]).size).toBe(1 + fallbacks.length);
    if (def.untrustedInput) expect(def.requires).not.toContain('tools');
    if (def.batchable) expect(catalog.get(primary)?.hasBatch).toBe(true);
  });

  test('can also run when one vendor is down', () => {
    const vendors = [primary, ...fallbacks].map((model) => model.split('/')[0]);
    // Long meetings with several speakers: only Google so far (T2.1-90).
    if (key !== 'stt.diarize') expect(new Set(vendors).size).toBeGreaterThan(1);
  });
});
