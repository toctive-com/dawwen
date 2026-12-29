// SPDX-License-Identifier: AGPL-3.0-only
// Postgres goes away and comes back, once cleanly and once killed like an OOM kill: no committed row is lost, and the
// API, the worker and PowerSync reconnect by themselves (06-quality §2.1, 02-architecture §8.1.1).
import { countMarks, tryWriteMark } from '../probes.ts';
import type { Scenario } from '../scenario.ts';
import { waitFor } from '../wait.ts';
import { BUDGET_MS, expectRecovered } from './recovery.ts';

export const postgresRestart: Scenario = {
  name: 'postgres-restart',
  title: 'Postgres restarts, cleanly and after a crash',
  covers: ['06-quality §2.1', 'T0.6-14'],
  async run(context) {
    const { stack, clock } = context;
    const faults: [string, () => void][] = [
      ['a clean restart', () => stack.restart('postgres')],
      [
        'a crash',
        () => {
          stack.kill('postgres');
          stack.start('postgres');
        },
      ],
    ];
    // Marks of an earlier run on a kept stack (CHAOS_KEEP=1) do not count.
    const run = String(clock.now());
    for (const [how, fault] of faults) {
      const tag = `before ${how} ${run}`;
      context.require(`a row is committed before ${how}`, tryWriteMark(stack, tag));
      fault();
      const { ms } = await waitFor(() => stack.health('postgres') === 'healthy', {
        what: `Postgres healthy after ${how}`,
        timeoutMs: BUDGET_MS.postgres,
        clock,
      });
      context.log(`Postgres healthy ${Math.round(ms / 1000)} s after ${how}`);
      await expectRecovered(context, `after ${how}`);
      context.check(`the row committed before ${how} is still there`, countMarks(stack, tag) === 1);
    }
  },
};
