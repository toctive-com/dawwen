// SPDX-License-Identifier: AGPL-3.0-only
// What a chaos scenario is, how one runs, and the report of a run (docs/qa/chaos.md).
import type { Stack } from './stack.ts';
import { type Clock, realClock } from './wait.ts';

export interface Check {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface Context {
  stack: Stack;
  clock: Clock;
  log: (message: string) => void;
  /** Records a check; a failed one fails the scenario, which still runs on. */
  check: (name: string, ok: boolean, detail?: string) => boolean;
  /** Records a check and stops the scenario when it failed: for a step that later steps build on. */
  require: (name: string, ok: boolean, detail?: string) => void;
  /** What the scenario could not check because the part it needs is not built yet; it does not fail the run. */
  gap: (text: string) => void;
}

export interface Scenario {
  /** For the command line: `pnpm chaos postgres-restart`. */
  name: string;
  title: string;
  /** The places of the plan that ask for it, such as `F0.6-AC11` or `06-quality §2.1`. */
  covers: readonly string[];
  /**
   * Why it cannot run yet, while what it would break does not exist: the run lists it as pending and does not fail.
   * Undefined once it can run.
   */
  pending?: string;
  run(context: Context): Promise<void>;
}

export type Status = 'passed' | 'failed' | 'pending';

export interface Outcome {
  name: string;
  title: string;
  covers: readonly string[];
  status: Status;
  ms: number;
  checks: Check[];
  gaps: string[];
  error?: string;
}

class Stopped extends Error {}

/**
 * Runs each scenario in turn; `heal` brings the stack back after each one, whatever happened, so the next one starts
 * from a whole stack. A scenario that cannot be healed stops the run: the next would only measure the leftovers.
 */
export async function runScenarios(
  scenarios: readonly Scenario[],
  options: {
    stack: Stack;
    heal: (stack: Stack) => void | Promise<void>;
    log: (message: string) => void;
    clock?: Clock;
  },
): Promise<Outcome[]> {
  const { stack, heal, log, clock = realClock } = options;
  const outcomes: Outcome[] = [];
  for (const scenario of scenarios) {
    const { name, title, covers } = scenario;
    if (scenario.pending !== undefined) {
      log(`${name}: pending, ${scenario.pending}`);
      outcomes.push({
        name,
        title,
        covers,
        status: 'pending',
        ms: 0,
        checks: [],
        gaps: [scenario.pending],
      });
      continue;
    }
    const checks: Check[] = [];
    const gaps: string[] = [];
    const check = (checkName: string, ok: boolean, detail?: string) => {
      checks.push(detail === undefined ? { name: checkName, ok } : { name: checkName, ok, detail });
      log(`${name}: ${ok ? 'ok  ' : 'FAIL'} ${checkName}${detail ? ` (${detail})` : ''}`);
      return ok;
    };
    const context: Context = {
      stack,
      clock,
      log: (message) => log(`${name}: ${message}`),
      check,
      require: (checkName, ok, detail) => {
        if (!check(checkName, ok, detail)) throw new Stopped(checkName);
      },
      gap: (text) => {
        gaps.push(text);
        log(`${name}: gap, ${text}`);
      },
    };
    const start = clock.now();
    let error: string | undefined;
    log(`${name}: ${title}`);
    try {
      await scenario.run(context);
    } catch (thrown) {
      if (!(thrown instanceof Stopped)) {
        error = thrown instanceof Error ? thrown.message : String(thrown);
        log(`${name}: error, ${error}`);
      }
    }
    let healed = true;
    try {
      await heal(stack);
    } catch (thrown) {
      healed = false;
      check(
        'the stack is whole again afterwards',
        false,
        thrown instanceof Error ? thrown.message : String(thrown),
      );
    }
    const failed = error !== undefined || checks.some(({ ok }) => !ok);
    outcomes.push({
      name,
      title,
      covers,
      status: failed ? 'failed' : 'passed',
      ms: clock.now() - start,
      checks,
      gaps,
      ...(error === undefined ? {} : { error }),
    });
    if (!healed) break;
  }
  return outcomes;
}

/** Exit code of a run: 1 when a scenario failed or none ran at all. Pending scenarios do not fail it. */
export function exitCode(outcomes: readonly Outcome[]): number {
  if (outcomes.some(({ status }) => status === 'failed')) return 1;
  return outcomes.some(({ status }) => status === 'passed') ? 0 : 1;
}

const ICON: Record<Status, string> = { passed: '✅', failed: '❌', pending: '⏸️' };

/** The report of a run in Markdown, for the summary of the workflow run and the milestone-exit checklist. */
export function summary(outcomes: readonly Outcome[]): string {
  const lines = [
    '# Chaos suite',
    '',
    '| Scenario | Result | Time | Covers |',
    '|---|---|---|---|',
    ...outcomes.map(
      ({ name, status, ms, covers }) =>
        `| \`${name}\` | ${ICON[status]} ${status} | ${Math.round(ms / 1000)} s | ${covers.join(', ')} |`,
    ),
  ];
  for (const outcome of outcomes) {
    if (outcome.checks.length === 0 && outcome.gaps.length === 0 && !outcome.error) continue;
    lines.push('', `## ${outcome.title} (\`${outcome.name}\`)`, '');
    for (const { name, ok, detail } of outcome.checks) {
      lines.push(`- ${ok ? '✅' : '❌'} ${name}${detail ? `: ${detail}` : ''}`);
    }
    if (outcome.error) lines.push(`- ❌ stopped: ${outcome.error}`);
    for (const gap of outcome.gaps) lines.push(`- ⏸️ not checked yet: ${gap}`);
  }
  return `${lines.join('\n')}\n`;
}
