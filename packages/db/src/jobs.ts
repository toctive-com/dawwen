// SPDX-License-Identifier: AGPL-3.0-only
// Jobs that a command sends in its own transaction (02-architecture §3.5 step 4, §6.1): the row of the job commits
// with the change that caused it, or neither does. A worker never sees a job whose capture rolled back, and a capture
// never waits for a job that was lost between two commits.
import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss, type Queue } from 'pg-boss';
import type { Transaction } from './database.js';

/** Runs a capture through the pipeline, from its first unfinished stage (§6.2). Payload: `CaptureProcessJob`. */
export const CAPTURE_PROCESS = 'capture.process';

export interface CaptureProcessJob {
  /** The worker's transaction runs in this tenant (T2.1-01: tenant from the job payload). */
  tenant_id: string;
  capture_id: string;
}

/**
 * Moves `people.last_interaction_at` of one person to their latest interaction (F3.6 Behavior 5, interactions.ts).
 * Payload: `PersonInteractionJob`. The job names the person and not a time: the worker reads the time from the rows
 * and only moves the column forward, so a replay, a retry or a job that runs late writes the same value.
 */
export const PERSON_INTERACTION = 'people.interaction';

export interface PersonInteractionJob {
  tenant_id: string;
  person_id: string;
}

/**
 * Materializes the nudge runs of one user again (E3 F3.7 Behavior 2, 02-architecture §7.2): sent with a change of
 * `user_settings` that moves their times (zone, city, work days, prayer settings; `nudgeClockMoved`). Payload:
 * `NudgeMaterializeJob`, keyed by the user. The worker reads the settings when it runs, so a late or repeated job
 * writes the same times.
 */
export const NUDGE_MATERIALIZE = 'nudge.materialize';

export interface NudgeMaterializeJob {
  tenant_id: string;
  user_id: string;
}

export interface Job {
  name: string;
  data: Record<string, unknown>;
  /**
   * One waiting job per key: sending it again while one waits is a no-op (§3.5 "singleton per capture"). Without it,
   * every send is a job of its own.
   */
  singletonKey?: string;
}

/** Sends jobs inside a transaction of the caller. */
export interface JobQueue {
  send: (tx: Transaction, job: Job) => Promise<void>;
}

/**
 * The queues that the API and the worker send to, with their policy. `stately`: per key at most one job waiting and
 * one running, so a capture is never processed twice at once and a reprocess may wait behind the running one. The
 * pipeline orchestrator (T2.1-01) adds the retries and the dead letters with `updateQueue`.
 */
export const SENT_QUEUES: Readonly<Record<string, Omit<Queue, 'name'>>> = {
  [CAPTURE_PROCESS]: { policy: 'stately' },
  // No key, one job per command: a job that waits for a person may be claimed while another command that links them
  // has not committed yet, so merging the second into it would lose that link. The job is one idempotent statement.
  [PERSON_INTERACTION]: { policy: 'standard' },
  // Per user one job waiting and one running. A send while one waits is dropped; the waiting job still sees the change,
  // because the worker reads the settings `FOR SHARE` and so waits for the command that holds the row to commit.
  [NUDGE_MATERIALIZE]: { policy: 'stately' },
};

export interface SenderOptions {
  /** Connect as `dawwen_app`. */
  connectionString: string;
  onError: (error: Error) => void;
  /** Connections of its own pool, which only reads the queues; the jobs go through the caller's transaction. */
  max?: number;
}

/**
 * A pg-boss that only sends: no polling, no maintenance, no schema changes (the `migrate` service owns the schema,
 * §9.2). It makes the queues of `SENT_QUEUES` when they are missing, as the worker would.
 *
 * It connects on the first job, not here: the API starts and answers `/healthz` without a database (the image check
 * of `pnpm images` runs it so), as its other pools do. A start that fails is tried again by the next job.
 */
export function createJobSender({
  connectionString,
  onError,
  max = 2,
}: SenderOptions): JobQueue & { stop: () => Promise<void> } {
  const boss = new PgBoss({
    connectionString,
    max,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  boss.on('error', onError);
  let started: Promise<void> | undefined;
  const start = async () => {
    await boss.start();
    // Changes nothing when the queue exists.
    for (const [name, options] of Object.entries(SENT_QUEUES))
      await boss.createQueue(name, options);
  };
  const ready = () => {
    started ??= start().catch((error: unknown) => {
      started = undefined;
      throw error;
    });
    return started;
  };
  return {
    send: async (tx, { name, data, singletonKey }) => {
      await ready();
      await boss.send(name, data, {
        ...(singletonKey !== undefined && { singletonKey }),
        db: fromDrizzle(tx, sql),
      });
    },
    // Never started: no pool to close.
    stop: async () => {
      if (!started) return;
      await started.catch(() => undefined);
      await boss.stop({ graceful: false });
    },
  };
}
