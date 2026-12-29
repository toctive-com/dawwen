// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { resolveUpload } from '../commands/registry.js';
import { parseArgs } from '../commands/execute.js';
import { setAiTaskConfig } from './ai-config.js';

const ID = '0195b1c4-6e7b-7c2e-9a51-3b8f2d4c6e10';
const reset = {
  id: ID,
  task_key: 'extract.items',
  primary_model: null,
  fallback_models: null,
  budget_fallback_model: null,
  params: null,
};

describe('ai.setTaskConfig', () => {
  test('takes a whole layer: every field, null for the default', () => {
    expect(parseArgs(setAiTaskConfig, reset)).toEqual(reset);
    const chosen = {
      ...reset,
      primary_model: 'openai/gpt-6.1-terra',
      fallback_models: ['anthropic/claude-haiku-5.5'],
      budget_fallback_model: 'greedy',
      params: { reasoning: 'low', temperature: 0.2 },
    };
    expect(parseArgs(setAiTaskConfig, chosen)).toEqual(chosen);
  });

  test('refuses a missing field, a fourth fallback, a bad task key and fields it does not know', () => {
    const { params: _, ...partial } = reset;
    expect(() => parseArgs(setAiTaskConfig, partial)).toThrow(/E_INVALID_ARGS params/);
    expect(() =>
      parseArgs(setAiTaskConfig, { ...reset, fallback_models: ['a/b', 'a/c', 'a/d', 'a/e'] }),
    ).toThrow(/fallback_models/);
    expect(() => parseArgs(setAiTaskConfig, { ...reset, task_key: 'Extract' })).toThrow(/task_key/);
    expect(() => parseArgs(setAiTaskConfig, { ...reset, enabled: false })).toThrow(/unknown field/);
  });

  test('is never uploaded by a device: AI settings are server-only (F0.9)', () => {
    expect(() => resolveUpload({ name: 'ai.setTaskConfig', v: 1, args: reset }, {})).toThrow(
      /E_NOT_CLIENT_CALLABLE/,
    );
  });
});
