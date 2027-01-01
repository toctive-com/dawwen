// SPDX-License-Identifier: AGPL-3.0-only
// Answers of `GET /v1/ai/config` and `GET /v1/ai/models` for the tests of Settings → AI models, in the shape the API
// gives. The ids are those of the stored catalog snapshot; nothing here calls a model.
import type { CatalogModel, EvalScore, TaskConfig } from '../src/settings/ai-models/model';

export const SCORE: EvalScore = { score: 84.6, floors_met: true, evaluated_at: '2026-12-20' };

export function aiTask(overrides: Partial<TaskConfig> = {}): TaskConfig {
  return {
    task_key: 'extract.items',
    requires: ['structured'],
    latency: 'L1',
    prompt_version: '1',
    max_output_tokens: 4000,
    defaults: {
      primary: 'google/gemini-3.8-flash',
      fallbacks: ['anthropic/claude-haiku-5.5'],
      budget_fallback: 'anthropic/claude-haiku-5.5',
      params: { reasoning: 'low' },
    },
    overridden: false,
    primary: {
      layer: 'default',
      model: { model_id: 'google/gemini-3.8-flash', problem: null, eval_score: null },
    },
    fallbacks: {
      layer: 'default',
      models: [{ model_id: 'anthropic/claude-haiku-5.5', problem: null, eval_score: null }],
    },
    budget_fallback: {
      layer: 'default',
      model: { model_id: 'anthropic/claude-haiku-5.5', problem: null, eval_score: null },
      without_model: null,
    },
    params: { layer: 'default', value: { reasoning: 'low' } },
    resolved: {
      models: ['google/gemini-3.8-flash', 'anthropic/claude-haiku-5.5'],
      budget_fallback: 'anthropic/claude-haiku-5.5',
      params: { reasoning: 'low' },
      enabled: true,
      max_cost_usd: 0.02,
      config_hash: 'f'.repeat(16),
    },
    problems: [],
    ...overrides,
  };
}

export function aiModel(overrides: Partial<CatalogModel> = {}): CatalogModel {
  return {
    model_id: 'google/gemini-3.8-flash',
    kind: 'chat',
    capabilities: ['tools', 'structured', 'temperature'],
    price: { prompt: '0.000000825', completion: '0.00000412' },
    context_length: 1_048_576,
    has_batch: false,
    has_zdr: true,
    reasoning: { mandatory: true, efforts: ['low', 'medium', 'high'] },
    expires_on: null,
    eval_score: null,
    ...overrides,
  };
}
