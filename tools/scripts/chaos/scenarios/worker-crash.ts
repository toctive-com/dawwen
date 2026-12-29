// SPDX-License-Identifier: AGPL-3.0-only
// The worker dies in the middle of a job: the job is not lost and not done twice. pg-boss gives the dead worker's job
// up after its expiry and the next worker runs it again (02-architecture §6.1). The job is a real one of the worker,
// held mid-way by a lock on the table it reads first, so the kill always lands inside it.
import { enqueueJob, jobState, PROBE_JOB } from '../probes.ts';
import type { Scenario } from '../scenario.ts';
import { waitFor } from '../wait.ts';
import { BUDGET_MS, expectRecovered } from './recovery.ts';

/** The psql session that holds the lock, found again by this name. */
const HOLDER = 'chaos-lock';
/**
 * A session of the worker (any but the lock holder) waiting for a lock in its query on `tenants`: the job's first
 * query, held by the lock.
 */
export const WORKER_WAITING = `
  SELECT count(*) FROM pg_stat_activity
    WHERE wait_event_type = 'Lock' AND datname = 'dawwen' AND application_name <> '${HOLDER}'
      AND query ILIKE '%tenants%'`;

/** Short, so the retry comes within the run; pg-boss looks for expired jobs every minute. */
const EXPIRE_SECONDS = 15;

export const workerCrash: Scenario = {
  name: 'worker-crash',
  title: 'The worker is killed in the middle of a job',
  covers: ['06-quality §2.1', 'T0.6-14'],
  async run(context) {
    const { stack, clock } = context;
    // In the background inside the container; the session ends when this scenario ends it.
    stack.compose([
      'exec',
      '--detach',
      '--env',
      `PGAPPNAME=${HOLDER}`,
      'postgres',
      'psql',
      '--dbname',
      'dawwen',
      '--command',
      'BEGIN; LOCK TABLE tenants IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(600); COMMIT;',
    ]);
    const release = () =>
      stack.sql(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = '${HOLDER}'`,
      );
    try {
      await waitFor(
        () =>
          stack.value(
            `SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a USING (pid)
               WHERE a.application_name = '${HOLDER}' AND l.relation = 'tenants'::regclass AND l.granted`,
          ) === '1',
        { what: 'the lock on tenants', timeoutMs: 20_000, clock },
      );
      const job = enqueueJob(stack, { expireSeconds: EXPIRE_SECONDS });
      // Active, and its query waits for the lock: the worker is inside the job.
      await waitFor(
        () => jobState(stack, job)?.state === 'active' && stack.value(WORKER_WAITING) !== '0',
        { what: `${PROBE_JOB} waiting inside its first query`, timeoutMs: 30_000, clock },
      );
      context.check('the job is running when the worker is killed', true);
      stack.kill('worker');
      // With the lock gone, a worker that had somehow lived on would finish the job now; no worker runs until the
      // start below, so the job must still be the dead worker's, active until its expiry.
      release();
      await waitFor(() => stack.value(WORKER_WAITING) === '0', {
        what: "the dead worker's query gone",
        timeoutMs: 20_000,
        clock,
      });
      const orphan = jobState(stack, job)?.state;
      context.check('the killed job is not marked done', orphan === 'active', orphan);
      stack.start('worker');
      try {
        const { ms, value } = await waitFor(
          () => {
            const state = jobState(stack, job);
            return state?.state === 'completed' ? state : undefined;
          },
          {
            what: 'the job done by the next worker',
            timeoutMs: BUDGET_MS.worker + EXPIRE_SECONDS * 1000,
            clock,
          },
        );
        context.check('the job is done by the next worker', true, `${Math.round(ms / 1000)} s`);
        context.check(
          'it ran again rather than being lost or skipped',
          value.retries >= 1,
          `retries ${value.retries}`,
        );
      } catch (error) {
        context.check(
          'the job is done by the next worker',
          false,
          error instanceof Error ? error.message : String(error),
        );
      }
      context.check(
        'nothing went to the dead letters',
        stack.value(`SELECT count(*) FROM pgboss.job WHERE name = 'dead_letters'`) === '0',
      );
      await expectRecovered(context, 'after the worker crash');
      context.gap(
        'a pipeline stage (transcribe, clean, extract) killed mid-way: the capture pipeline comes with F2.1',
      );
    } finally {
      release();
    }
  },
};
