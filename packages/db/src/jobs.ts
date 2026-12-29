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

export interface Job {
  name: string;
  data: Record<string, unknown>;
  /** One waiting job per key: sending it again while one waits is a no-op (§3.5 "singleton per capture"). */
  singletonKey: string;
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
 */
export async function createJobSender({
  connectionString,
  onError,
  max = 2,
}: SenderOptions): Promise<JobQueue & { stop: () => Promise<void> }> {
  const boss = new PgBoss({
    connectionString,
    max,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  boss.on('error', onError);
  await boss.start();
  // Changes nothing when the queue exists.
  for (const [name, options] of Object.entries(SENT_QUEUES)) await boss.createQueue(name, options);
  return {
    send: async (tx, { name, data, singletonKey }) => {
      await boss.send(name, data, { singletonKey, db: fromDrizzle(tx, sql) });
    },
    stop: () => boss.stop({ graceful: false }),
  };
}
