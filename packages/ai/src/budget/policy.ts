// SPDX-License-Identifier: AGPL-3.0-only
// What a budget allows (03-ai §8.2, §5.8, D-026): its state from the spend, the alerts a new cost crosses, how a task
// runs in each state, and the daily limit of escalations with the pacing guard. Plain functions; store.ts reads and
// writes the rows. Capture never stops: at `capped` the tasks of a capture run on their budget fallback.
import { type BudgetState, daysInMonth, type LocalDate, type SpendScope } from '@dawwen/core';
import type { ResolvedTask } from '../registry/resolve.js';
import { WITHOUT_MODEL, type WithoutModel } from '../registry/types.js';

/** The defaults of a new budget per scope: D-026 ($50, alerts at 50/80/100 %), D-059 and D-084 ($10, 80/100 %). */
export const BUDGET_DEFAULTS: Readonly<
  Record<SpendScope, { capUsd: number; alertLevels: readonly number[] }>
> = {
  ai: { capUsd: 50, alertLevels: [50, 80, 100] },
  whatsapp: { capUsd: 10, alertLevels: [80, 100] },
  ops: { capUsd: 10, alertLevels: [80, 100] },
};

/** The default daily limit of escalations to `agent.chat.deep`; the $50 fit holds only at 4 (§8.5). */
export const ESCALATION_CAP = 4;
/** The default share of the cap for the captures of other people over WhatsApp (F9.4). */
export const NON_OWNER_CAPTURE_PCT = 10;
/** Month-to-date spend over this share of the straight line to the cap trips the pacing guard (§8.2). */
export const PACE_TOLERANCE = 1.2;

/** Where each state starts, in percent of the cap. */
const STATE_FROM: readonly [BudgetState, number][] = [
  ['capped', 100],
  ['degraded', 80],
  ['warn', 50],
];

/** The state of a spend against its cap. A cap of 0 is used up at once. */
export function stateOf(spentUsd: number, capUsd: number): BudgetState {
  const percent = capUsd > 0 ? (spentUsd / capUsd) * 100 : Number.POSITIVE_INFINITY;
  return STATE_FROM.find(([, from]) => percent >= from)?.[0] ?? 'ok';
}

/**
 * The alert levels that a spend passed in going from `beforeUsd` to `afterUsd`, lowest first. A level is reached at
 * exactly its share of the cap, so a cost that lands on $40 of $50 alerts at 80 %.
 */
export function crossedLevels(
  beforeUsd: number,
  afterUsd: number,
  capUsd: number,
  levels: readonly number[],
): number[] {
  if (afterUsd <= beforeUsd) return [];
  const reached = (spent: number, level: number) =>
    capUsd > 0 ? spent * 100 >= level * capUsd : spent > 0 || level === 0;
  return [...new Set(levels)]
    .filter((level) => reached(afterUsd, level) && !reached(beforeUsd, level))
    .sort((a, b) => a - b);
}

/** The background tasks that use their budget fallback from 80 % (§8.2 `degraded`). */
export const DEGRADED_TASKS: ReadonlySet<string> = new Set([
  'letter.monthly',
  'pulse.business',
  'nudge.compose',
  'detect.conflicts',
  'close.day',
]);
/** Paused from 80 %: the images are kept, and their captures are filed from the note (F1.6). */
export const PAUSED_FROM_DEGRADED: ReadonlySet<string> = new Set(['extract.image']);

/** How a task runs under a budget: on these models, or without a model (§1.2 budget fallback). */
export type BudgetRoute =
  | { kind: 'models'; task: ResolvedTask; budgetFallback: boolean }
  | { kind: WithoutModel }
  /** No call at all: an `ops` budget at its cap (06-quality §2.7.1). The probe records a skip, never a pass. */
  | { kind: 'stop' };

function fallbackOf(task: ResolvedTask): BudgetRoute {
  const fallback = task.budgetFallback;
  if ((WITHOUT_MODEL as readonly string[]).includes(fallback)) {
    return { kind: fallback as WithoutModel };
  }
  return { kind: 'models', task: { ...task, models: [fallback] }, budgetFallback: true };
}

/**
 * The degradation ladder of §8.2. At `ok` and `warn` a task runs as configured; at `degraded` the L2/L3 generative tasks
 * take their budget fallback and `extract.image` pauses; at `capped` every task takes its budget fallback, which for the
 * tasks of a capture is a model or code, never `pause`. An `ops` budget never degrades: below its cap every task runs as
 * configured, and at the cap the call is stopped. Escalation is decided by `mayEscalate`, not here.
 */
export function budgetRoute(
  task: ResolvedTask,
  state: BudgetState,
  scope: SpendScope = 'ai',
): BudgetRoute {
  const asIs: BudgetRoute = { kind: 'models', task, budgetFallback: false };
  // Ops traffic measures the real models: it never degrades, and at its cap it stops (06-quality §2.7.1).
  if (scope === 'ops') return state === 'capped' ? { kind: 'stop' } : asIs;
  switch (state) {
    case 'ok':
    case 'warn':
      return asIs;
    case 'degraded':
      if (PAUSED_FROM_DEGRADED.has(task.key)) return { kind: 'pause' };
      return DEGRADED_TASKS.has(task.key) ? fallbackOf(task) : asIs;
    case 'capped':
      return fallbackOf(task);
  }
}

/**
 * Whether a reply is spoken (§8.2): always below 80 %; from 80 % only in car or voice mode and in the morning brief;
 * never at the cap, where the brief is text only.
 */
export function speaks(
  state: BudgetState,
  { voiceMode, brief }: { voiceMode: boolean; brief: boolean },
  scope: SpendScope = 'ai',
): boolean {
  if (state === 'ok' || state === 'warn') return true;
  if (scope === 'ops') return state !== 'capped';
  return state === 'degraded' && (voiceMode || brief);
}

/** The deterministic escalation rules of §5.8. */
export const ESCALATION_RULES = {
  planning: 1,
  riskyTools: 2,
  explicitRequest: 3,
  recovery: 4,
  longContext: 5,
} as const;
export type EscalationRule = (typeof ESCALATION_RULES)[keyof typeof ESCALATION_RULES];

export type EscalationRefusal =
  /** At the cap of the month: no escalation. */
  | 'capped'
  /** From 80 %: only an explicit request escalates. */
  | 'degraded'
  /** Today's escalations are used up (the owner's limit, or less while the pacing guard trips). */
  | 'daily_cap';

/** Whether the state lets this rule escalate at all; the daily limit is checked by the store. */
export function mayEscalate(
  state: BudgetState,
  rule: EscalationRule,
  scope: SpendScope = 'ai',
): EscalationRefusal | null {
  if (state === 'capped') return 'capped';
  // Ops traffic (the agent probe runs both tiers) is not degraded below its cap; the daily limit still holds.
  if (scope === 'ops') return null;
  if (state === 'degraded' && rule !== ESCALATION_RULES.explicitRequest) return 'degraded';
  return null;
}

export interface Pace {
  /** Today's limit of escalations: the owner's, halved once for every day in a row that ended over pace. */
  cap: number;
  /** The days in a row, up to yesterday, that ended over pace. 0: on pace. */
  daysOver: number;
}

/**
 * The pacing guard of §8.2: a day ends over pace when the month-to-date spend exceeds
 * `cap × (day ÷ days in month) × 1.2`. Each such day in a row halves the escalation limit (4 → 2 → 1, never below 1
 * unless the owner set 0); the first day back on pace gives it back. Only days that have ended count, so the limit
 * holds for the whole of today.
 *
 * @param dailyUsd The spend of each day of the month, by day of the month (1–31).
 */
export function paceOf(
  baseCap: number,
  capUsd: number,
  dailyUsd: ReadonlyMap<number, number>,
  today: LocalDate,
): Pace {
  const days = daysInMonth(today.year, today.month);
  let spent = 0;
  let daysOver = 0;
  for (let day = 1; day < today.day; day++) {
    spent += dailyUsd.get(day) ?? 0;
    daysOver = spent > capUsd * (day / days) * PACE_TOLERANCE ? daysOver + 1 : 0;
  }
  const cap = baseCap === 0 ? 0 : Math.max(1, Math.floor(baseCap / 2 ** daysOver));
  return { cap, daysOver };
}
