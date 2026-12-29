// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import { TASK_KEYS, type TaskKey } from '../registry/defaults.js';
import { resolveTask } from '../registry/resolve.js';
import {
  BUDGET_DEFAULTS,
  budgetRoute,
  crossedLevels,
  DEGRADED_TASKS,
  ESCALATION_RULES,
  mayEscalate,
  paceOf,
  PAUSED_FROM_DEGRADED,
  speaks,
  stateOf,
} from './policy.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const resolved = (key: TaskKey) =>
  resolveTask(key, {}, { catalog, now: new Date('2026-12-20') }).task;

test('the defaults per scope: $50 with alerts at 50/80/100 % for AI (D-026), $10 for WhatsApp and ops', () => {
  expect(BUDGET_DEFAULTS).toEqual({
    ai: { capUsd: 50, alertLevels: [50, 80, 100] },
    whatsapp: { capUsd: 10, alertLevels: [80, 100] },
    ops: { capUsd: 10, alertLevels: [80, 100] },
  });
});

describe('stateOf', () => {
  test.each([
    [0, 'ok'],
    [24.99, 'ok'],
    [25, 'warn'],
    [39.99, 'warn'],
    [40, 'degraded'],
    [49.999, 'degraded'],
    [50, 'capped'],
    [80, 'capped'],
  ] as const)('$%s of $50 is %s', (spent, state) => {
    expect(stateOf(spent, 50)).toBe(state);
  });

  test('a cap of 0 is used up at once', () => {
    expect(stateOf(0, 0)).toBe('capped');
  });
});

describe('crossedLevels', () => {
  const levels = [50, 80, 100];
  test('[F0.8-AC4] a cost that brings the spend to $40 of $50 crosses 80 % once', () => {
    expect(crossedLevels(39.5, 40, 50, levels)).toEqual([80]);
    expect(crossedLevels(40, 41, 50, levels)).toEqual([]);
  });
  test('one large cost crosses every level it passes, lowest first', () => {
    expect(crossedLevels(10, 60, 50, [100, 50, 80, 80])).toEqual([50, 80, 100]);
  });
  test('a spend that goes down crosses nothing', () => {
    expect(crossedLevels(45, 20, 50, levels)).toEqual([]);
  });
});

describe('budgetRoute: the ladder of 03-ai §8.2', () => {
  test('below 80 % every task runs as configured', () => {
    for (const state of ['ok', 'warn'] as const) {
      for (const key of TASK_KEYS) {
        expect(budgetRoute(resolved(key), state)).toMatchObject({
          kind: 'models',
          budgetFallback: false,
        });
      }
    }
  });

  test('from 80 % the L2/L3 generative tasks take their budget fallback and extract.image pauses', () => {
    for (const key of TASK_KEYS) {
      const route = budgetRoute(resolved(key), 'degraded');
      if (PAUSED_FROM_DEGRADED.has(key)) expect(route).toEqual({ kind: 'pause' });
      else if (!DEGRADED_TASKS.has(key)) expect(route).toMatchObject({ budgetFallback: false });
    }
    expect(budgetRoute(resolved('nudge.compose'), 'degraded')).toEqual({ kind: 'template' });
    expect(budgetRoute(resolved('letter.monthly'), 'degraded')).toEqual({ kind: 'pause' });
    expect(budgetRoute(resolved('close.day'), 'degraded')).toMatchObject({
      kind: 'models',
      budgetFallback: true,
      task: { models: ['anthropic/claude-haiku-5.5'] },
    });
  });

  test('[F0.8-AC4] at the cap every task takes its budget fallback, and the tasks of a capture never pause', () => {
    for (const key of TASK_KEYS) {
      const task = resolved(key);
      const route = budgetRoute(task, 'capped');
      if (route.kind === 'models') expect(route.task.models).toEqual([task.budgetFallback]);
      else expect(route.kind).toBe(task.budgetFallback);
    }
    for (const key of [
      'stt.transcribe',
      'text.cleanup',
      'extract.items',
      'extract.datetime',
      'intent.whatsapp',
    ] as const) {
      expect(budgetRoute(resolved(key), 'capped').kind, key).not.toBe('pause');
    }
    expect(budgetRoute(resolved('text.cleanup'), 'capped')).toEqual({ kind: 'greedy' });
    expect(budgetRoute(resolved('agent.chat.deep'), 'capped')).toMatchObject({
      task: { models: ['anthropic/claude-haiku-5.5'] },
    });
  });
});

describe('speaks', () => {
  test('replies are spoken below 80 %, from 80 % only in voice mode or the brief, never at the cap', () => {
    const quiet = { voiceMode: false, brief: false };
    expect(speaks('warn', quiet)).toBe(true);
    expect(speaks('degraded', quiet)).toBe(false);
    expect(speaks('degraded', { voiceMode: true, brief: false })).toBe(true);
    expect(speaks('degraded', { voiceMode: false, brief: true })).toBe(true);
    expect(speaks('capped', { voiceMode: true, brief: true })).toBe(false);
  });
});

describe('mayEscalate', () => {
  test('every rule below 80 %, only an explicit request from 80 %, none at the cap', () => {
    for (const rule of Object.values(ESCALATION_RULES)) {
      expect(mayEscalate('ok', rule)).toBeNull();
      expect(mayEscalate('warn', rule)).toBeNull();
      expect(mayEscalate('capped', rule)).toBe('capped');
      expect(mayEscalate('degraded', rule)).toBe(
        rule === ESCALATION_RULES.explicitRequest ? null : 'degraded',
      );
    }
  });
});

describe('the ops scope (06-quality §2.7.1)', () => {
  test('never degrades: below its cap every task runs as configured, at the cap the call stops', () => {
    for (const key of TASK_KEYS) {
      const task = resolved(key);
      for (const state of ['ok', 'warn', 'degraded'] as const) {
        expect(budgetRoute(task, state, 'ops'), `${key} ${state}`).toEqual({
          kind: 'models',
          task,
          budgetFallback: false,
        });
      }
      expect(budgetRoute(task, 'capped', 'ops'), key).toEqual({ kind: 'stop' });
    }
  });

  test('escalates on every rule below its cap and on none at it', () => {
    for (const rule of Object.values(ESCALATION_RULES)) {
      expect(mayEscalate('degraded', rule, 'ops')).toBeNull();
      expect(mayEscalate('capped', rule, 'ops')).toBe('capped');
    }
  });

  test('speaks below its cap, also from 80 %', () => {
    const quiet = { voiceMode: false, brief: false };
    expect(speaks('degraded', quiet, 'ops')).toBe(true);
    expect(speaks('capped', quiet, 'ops')).toBe(false);
  });
});

describe('paceOf: the pacing guard', () => {
  // December has 31 days: on pace after day d means at most 50 × d/31 × 1.2 ≈ $1.935 a day.
  const december = (day: number) => ({ year: 2026, month: 12, day });
  const spend = (...days: number[]) => new Map(days.map((usd, index) => [index + 1, usd]));

  test('on pace, the owner’s limit holds', () => {
    expect(paceOf(4, 50, spend(1.5, 1.5, 1.5), december(4))).toEqual({ cap: 4, daysOver: 0 });
  });

  test('each day in a row over pace halves the limit: 4 → 2 → 1, and never below 1', () => {
    const fast = spend(3, 3, 3, 3);
    expect(paceOf(4, 50, fast, december(2))).toEqual({ cap: 2, daysOver: 1 });
    expect(paceOf(4, 50, fast, december(3))).toEqual({ cap: 1, daysOver: 2 });
    expect(paceOf(4, 50, fast, december(5))).toEqual({ cap: 1, daysOver: 4 });
  });

  test('back on pace gives the limit back', () => {
    // $3 on the 1st is over pace; nothing on the 2nd brings the month back under the line.
    expect(paceOf(4, 50, spend(3, 0), december(3))).toEqual({ cap: 4, daysOver: 0 });
  });

  test('today does not count until it ends, and a limit of 0 stays 0', () => {
    expect(paceOf(4, 50, spend(40), december(1))).toEqual({ cap: 4, daysOver: 0 });
    expect(paceOf(0, 50, spend(1), december(2))).toEqual({ cap: 0, daysOver: 0 });
  });
});
