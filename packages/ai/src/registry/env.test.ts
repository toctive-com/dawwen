// SPDX-License-Identifier: AGPL-3.0-only
import { EnvError } from '@dawwen/core';
import { expect, test } from 'vitest';
import { TASK_KEYS } from './defaults.js';
import { parseAiEnv } from './env.js';

test('reads the variables of each task and leaves the others alone', () => {
  expect(
    parseAiEnv({
      DAWWEN_AI__EXTRACT_ITEMS__MODEL: 'openrouter:openai/gpt-6.1-terra',
      DAWWEN_AI__EXTRACT_ITEMS__FALLBACKS: 'anthropic/claude-haiku-5.5, openai/gpt-6-luna',
      DAWWEN_AI__AGENT_CHAT_DEEP__PARAMS: '{"reasoning":"high"}',
      DAWWEN_AI__STT_TRANSCRIBE__MODEL: 'azure:ar-EG',
      DAWWEN_AI__TTS_SPEAK__MODEL: ' ',
      DAWWEN_AI_STRICT_ZDR: '1',
      PATH: '/bin',
    }),
  ).toEqual({
    'extract.items': {
      primary: 'openai/gpt-6.1-terra',
      fallbacks: ['anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'],
    },
    'agent.chat.deep': { params: { reasoning: 'high' } },
    'stt.transcribe': { primary: 'azure:ar-EG' },
  });
});

test('names every wrong variable, without its value', () => {
  const variables = {
    DAWWEN_AI__EXTRACT_ITEM__MODEL: 'secret/a',
    DAWWEN_AI__EXTRACT_ITEMS__MODELS: 'secret/b',
    DAWWEN_AI__EXTRACT_ITEMS__MODEL__X: 'secret/c',
    DAWWEN_AI__EXTRACT_ITEMS__MODEL: 'secret d',
    DAWWEN_AI__EXTRACT_ITEMS__FALLBACKS: 'secret/1,secret/2,secret/3,secret/4',
    DAWWEN_AI__EXTRACT_ITEMS__PARAMS: '{secret',
    DAWWEN_AI__AGENT_CHAT__PARAMS: '{"reasoning":"secret"}',
    DAWWEN_AI__PLAN_DAILY__PARAMS: '{"secret":1}',
    DAWWEN_AI__CLOSE_DAY__PARAMS: '{"max_tokens":9999999}',
  };
  let error: unknown;
  try {
    parseAiEnv(variables);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(EnvError);
  const { message } = error as EnvError;
  for (const name of Object.keys(variables)) expect(message).toContain(`  ${name}: `);
  expect(message).not.toContain('secret');
});

test('every task has its own name there', () => {
  const names = TASK_KEYS.map((key) => key.toUpperCase().replaceAll('.', '_'));
  expect(new Set(names).size).toBe(names.length);
});
