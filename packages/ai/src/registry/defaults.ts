// SPDX-License-Identifier: AGPL-3.0-only
// The model for every task, as 03-ai §1.2, §5.5 and §8.6 choose it. A change needs an eval report (§6.5).
import type { TaskDef } from './types.js';

const FLASH = 'google/gemini-3.8-flash';
const FLASH_LITE = 'google/gemini-3.1-flash-lite';
const HYDROGEN = 'google/gemini-4-hydrogen';
const HAIKU = 'anthropic/claude-haiku-5.5';
const SONNET = 'anthropic/claude-sonnet-5.5';
const LUNA = 'openai/gpt-6-luna';
const TERRA = 'openai/gpt-6.1-terra';
const SOL = 'openai/gpt-6.2-sol';

const TIMEOUT_MS = { L0: 15_000, L1: 30_000, L2: 180_000, L3: 180_000 };

type Defaults = Pick<TaskDef, 'latency' | 'requires' | 'chain'> &
  Partial<TaskDef> & {
    /** Tokens in, tokens out, USD. */
    limits: readonly [number, number, number];
  };

const task = ({ limits: [maxInputTokens, maxOutputTokens, maxCostUsd], ...def }: Defaults) =>
  ({
    promptVersion: '1',
    budget: { maxInputTokens, maxOutputTokens, maxCostUsd },
    params: { reasoning: 'off' },
    timeoutMs: TIMEOUT_MS[def.latency],
    batchable: false,
    untrustedInput: false,
    ...def,
  }) satisfies TaskDef;

const chain = (primary: string, fallbacks: string[], budgetFallback: string) => ({
  primary,
  fallbacks,
  budgetFallback,
});

const reviewTurn = task({
  latency: 'L0',
  requires: ['tools', 'structured'],
  limits: [80_000, 3000, 0.3],
  chain: chain(TERRA, [SONNET, SOL], HAIKU),
  params: { reasoning: 'low' },
  commitParams: { reasoning: 'medium' },
});

/** `embed.text` follows with the choice of its model (T3.5-90), because stored vectors depend on it. */
export const TASKS = {
  // Capture and understanding
  'stt.transcribe': task({
    latency: 'L1',
    requires: ['audio_in'],
    limits: [12_000, 4000, 0.03],
    chain: chain(FLASH, ['google/gemini-3.5-flash-lite', 'qwen/qwen3.8-omni-flash'], FLASH_LITE),
    hedge: true,
    untrustedInput: true,
  }),
  'stt.utterance': task({
    latency: 'L0',
    requires: ['audio_in'],
    limits: [2000, 300, 0.002],
    chain: chain(FLASH_LITE, ['qwen/qwen3.8-omni-flash'], FLASH_LITE),
    untrustedInput: true,
  }),
  'stt.diarize': task({
    latency: 'L2',
    requires: ['audio_in'],
    limits: [14_000, 6000, 0.07],
    chain: chain(FLASH, [HYDROGEN], FLASH),
    untrustedInput: true,
  }),
  'text.cleanup': task({
    latency: 'L1',
    requires: ['structured'],
    limits: [4000, 3000, 0.01],
    chain: chain(FLASH_LITE, ['qwen/qwen3.8-flash', 'mistralai/mistral-5-flash'], 'greedy'),
    untrustedInput: true,
  }),
  'extract.items': task({
    latency: 'L1',
    requires: ['structured'],
    promptVersion: '4',
    limits: [9600, 2500, 0.03],
    chain: chain(FLASH, [TERRA, HAIKU], HAIKU),
    params: { reasoning: 'minimal' },
    hedge: true,
    untrustedInput: true,
  }),
  'extract.datetime': task({
    latency: 'L1',
    requires: ['structured'],
    limits: [3000, 400, 0.005],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], 'greedy'),
    untrustedInput: true,
  }),
  'route.workspace': task({
    latency: 'L1',
    requires: ['structured'],
    limits: [3000, 400, 0.005],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], 'greedy'),
    untrustedInput: true,
  }),
  'intent.whatsapp': task({
    latency: 'L1',
    requires: ['structured'],
    limits: [3000, 400, 0.005],
    chain: chain(HAIKU, [LUNA, 'deepseek/deepseek-v4.1-flash'], HAIKU),
    untrustedInput: true,
  }),
  'parse.email': task({
    latency: 'L2',
    requires: ['structured'],
    limits: [12_000, 1500, 0.01],
    chain: chain(FLASH_LITE, [HAIKU], FLASH_LITE),
    untrustedInput: true,
  }),
  'extract.image': task({
    latency: 'L2',
    requires: ['image_in', 'structured'],
    limits: [6000, 1500, 0.02],
    chain: chain(FLASH, [FLASH_LITE, TERRA], 'pause'),
    untrustedInput: true,
  }),

  // Agent
  'agent.chat': task({
    latency: 'L0',
    requires: ['tools'],
    limits: [30_000, 1500, 0.01],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], HAIKU),
  }),
  'agent.chat.deep': task({
    latency: 'L0',
    requires: ['tools'],
    limits: [45_000, 1500, 0.11],
    chain: chain(TERRA, [SONNET, HYDROGEN], HAIKU),
    params: { reasoning: 'low' },
  }),
  'agent.tool_use': task({
    latency: 'L2',
    requires: ['tools'],
    limits: [30_000, 1500, 0.01],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], 'pause'),
    params: { reasoning: 'medium' },
  }),
  // F3.6 Behavior 4a layer 2: one fact, a tiny answer, while the owner waits for the agent or the person page. The
  // runner has its own short timeout, and every failure counts as sensitive, so `greedy` at the budget cap means the
  // lexicon alone and a tap for every fact (fail closed).
  'facts.sensitivity': task({
    latency: 'L0',
    requires: ['structured'],
    limits: [1500, 100, 0.002],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], 'greedy'),
    untrustedInput: true,
  }),
  'search.rewrite': task({
    latency: 'L0',
    requires: ['structured'],
    limits: [3000, 400, 0.005],
    chain: chain(HAIKU, [LUNA], HAIKU),
  }),
  'nudge.compose': task({
    latency: 'L2',
    promptVersion: '2',
    requires: ['structured'],
    limits: [3000, 400, 0.005],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], 'template'),
  }),
  'agent.summarize': task({
    latency: 'L2',
    requires: ['structured'],
    limits: [12_000, 600, 0.005],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], HAIKU),
  }),

  // Planning and reflection
  'plan.daily': task({
    latency: 'L2',
    requires: ['structured'],
    limits: [25_000, 4000, 0.15],
    chain: chain(TERRA, [SOL, SONNET], 'greedy'),
    params: { reasoning: 'medium' },
  }),
  'brief.morning.script': task({
    latency: 'L2',
    requires: ['structured'],
    limits: [20_000, 2500, 0.1],
    chain: chain(TERRA, [SONNET, HYDROGEN], 'template'),
    params: { reasoning: 'low' },
  }),
  'tts.speak': task({
    latency: 'L0',
    requires: ['audio_out'],
    limits: [2000, 6000, 0.1],
    chain: chain('google/gemini-3.8-flash-lite-tts', ['elevenlabs/eleven-v4-turbo'], 'pause'),
  }),
  'close.day': task({
    latency: 'L1',
    requires: ['structured'],
    limits: [20_000, 2000, 0.1],
    chain: chain(FLASH, [SONNET], HAIKU),
    params: { reasoning: 'low' },
  }),
  'review.weekly': reviewTurn,
  'review.season': reviewTurn,
  'goal.match': task({
    latency: 'L2',
    requires: ['structured'],
    limits: [3000, 400, 0.005],
    chain: chain(HAIKU, [LUNA, FLASH_LITE], 'greedy'),
  }),
  'letter.monthly': task({
    latency: 'L3',
    requires: [],
    limits: [60_000, 3000, 0.2],
    chain: chain(SONNET, [HYDROGEN], 'pause'),
    params: { reasoning: 'medium' },
    batchable: true,
  }),
  'summarize.meeting': task({
    latency: 'L2',
    requires: ['long_ctx', 'structured'],
    limits: [120_000, 6000, 0.3],
    chain: chain(HYDROGEN, [SONNET], FLASH),
    params: { reasoning: 'low' },
    untrustedInput: true,
  }),
  'goal.breakdown': task({
    latency: 'L1',
    requires: ['structured'],
    limits: [15_000, 4000, 0.1],
    chain: chain(SOL, [SONNET], HAIKU),
    params: { reasoning: 'medium' },
  }),
  'detect.conflicts': task({
    latency: 'L2',
    requires: ['structured'],
    limits: [25_000, 2000, 0.05],
    chain: chain(FLASH, [TERRA], 'pause'),
    params: { reasoning: 'low' },
  }),
  'pulse.business': task({
    latency: 'L3',
    requires: ['structured'],
    limits: [10_000, 1000, 0.01],
    chain: chain(FLASH_LITE, [HAIKU], 'pause'),
    params: { reasoning: 'low' },
    batchable: true,
  }),
  'wrapped.yearly': task({
    latency: 'L3',
    requires: ['long_ctx', 'structured'],
    limits: [600_000, 15_000, 2],
    chain: chain(SONNET, [HYDROGEN], 'pause'),
    params: { reasoning: 'medium' },
    batchable: true,
  }),
} as const satisfies Record<string, TaskDef>;

export type TaskKey = keyof typeof TASKS;
export const TASK_KEYS = Object.keys(TASKS) as TaskKey[];
