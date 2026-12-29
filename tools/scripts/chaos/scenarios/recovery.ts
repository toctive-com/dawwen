// SPDX-License-Identifier: AGPL-3.0-only
// The checks after every fault: each part of the stack works again, within its budget, and how long it took.
import {
  ApiProbe,
  enqueueJob,
  powersyncReplicates,
  tryWriteMark,
  workerFinished,
} from '../probes.ts';
import type { Context } from '../scenario.ts';
import { waitFor } from '../wait.ts';

/**
 * Budgets of a return, generous for a shared CI runner: they catch a service that never comes back or needs a hand,
 * not a slow second. pg-boss looks for work every 2 s and PowerSync reconnects with its own backoff.
 */
export const BUDGET_MS = {
  postgres: 60_000,
  api: 60_000,
  worker: 120_000,
  powersync: 120_000,
} as const;

/**
 * Postgres takes writes, the API serves a request that writes, the worker finishes a new job, PowerSync streams.
 * `when` ends each check's name: `after a crash`, `while B2 unreachable`.
 */
export async function expectRecovered(context: Context, when: string): Promise<void> {
  const { stack, clock, check } = context;
  const step = async (name: string, budget: number, probe: () => boolean | Promise<boolean>) => {
    try {
      const { ms } = await waitFor(probe, { what: name, timeoutMs: budget, clock });
      return check(`${name} ${when}`, true, `${Math.round(ms / 1000)} s`);
    } catch (error) {
      return check(
        `${name} ${when}`,
        false,
        error instanceof Error ? error.message : String(error),
      );
    }
  };
  await step('Postgres takes writes', BUDGET_MS.postgres, () => tryWriteMark(stack, 'probe'));
  const api = new ApiProbe(stack, clock);
  await step('the API serves a request that writes', BUDGET_MS.api, () => api.serves());
  let job: string | undefined;
  await step('the worker finishes a new job', BUDGET_MS.worker, () => {
    job ??= enqueueJob(stack);
    return workerFinished(stack, job);
  });
  await step('PowerSync replicates', BUDGET_MS.powersync, () => powersyncReplicates(stack));
}
