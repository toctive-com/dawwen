// SPDX-License-Identifier: AGPL-3.0-only
// `scheduler.tick` (02-architecture §7.2): every minute, takes the `scheduled_runs` that are due, starts the job of
// each with `singletonKey = <run id>:<due time>`, and moves the run to its next time. The job is sent in the same
// transaction that moves the run, so a tick that fails or is killed either did both or neither, and a run never
// starts twice. Each kind of run has a handler: `nudge` (F3.7, nudges/evaluate.ts); reminders (T4.3-05) and the
// briefs, plans and reviews add theirs.
import type { ScheduledRunKind } from '@dawwen/core';
import {
  advanceRun,
  type Database,
  type DueRun,
  dueRunTenants,
  takeDueRuns,
  type Transaction,
} from '@dawwen/db';
import { type Logger, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { fromDrizzle, type PgBoss } from 'pg-boss';

export const SCHEDULER_TICK = 'scheduler.tick';
/** Every minute, the finest step of a pg-boss schedule. */
export const TICK_SCHEDULE = '* * * * *';
/** §6.1: 50 s, so a tick that hangs is failed before the next one is due. */
export const TICK_EXPIRE_SECONDS = 50;

/** What a due run does now. */
export interface RunPlan {
  /** The job it starts; none when it is skipped. */
  job?: { name: string; data: object };
  /**
   * The due time the job runs for, in its key `<run id>:<due time>`: the latest one missed within grace after downtime.
   * Default: the row's `next_run_at`.
   */
  dueAt?: Date;
  /** Its next due time; NULL: nothing more to run. */
  next: Date | null;
  /** Why it starts nothing: too late (past its grace), or nothing runs it any more. */
  skipped?: 'late' | 'unknown';
}

export interface RunHandler {
  readonly kind: ScheduledRunKind;
  /** Decides about one due run, in the tenant's transaction that holds it. */
  plan: (run: DueRun, tx: Transaction, now: Date) => Promise<RunPlan>;
}

export interface TickLimits {
  /** Runs per tenant and tick, so one tenant never takes a whole tick; the rest wait for the next minute. */
  perTenant: number;
  /** A tick stops between tenants after this long, well within `TICK_EXPIRE_SECONDS`. */
  budgetMs: number;
}

export const TICK_LIMITS: TickLimits = { perTenant: 200, budgetMs: 40_000 };

export interface TickResult {
  /** Jobs started. */
  started: number;
  /** Runs moved on without a job. */
  skipped: number;
  /** Runs whose handler failed; they stay due. */
  failed: number;
  /** The tick ran out of time, or pg-boss aborted it, with tenants left. */
  stopped?: true;
}

export class SchedulerTick implements OnApplicationBootstrap {
  private readonly handlers: ReadonlyMap<ScheduledRunKind, RunHandler>;
  private readonly limits: TickLimits;

  constructor(
    private readonly boss: PgBoss,
    /** Takes and moves the runs per tenant, under its row-level security, and sends their jobs. */
    private readonly app: Database,
    /** Finds the tenants with runs due. */
    private readonly ops: Database,
    private readonly log: Logger,
    private readonly clock: () => Date,
    handlers: readonly RunHandler[],
    limits: Partial<TickLimits> = {},
  ) {
    const byKind = new Map<ScheduledRunKind, RunHandler>();
    for (const handler of handlers) {
      if (byKind.has(handler.kind)) throw new Error(`Two handlers for runs of ${handler.kind}`);
      byKind.set(handler.kind, handler);
    }
    this.handlers = byKind;
    this.limits = { ...TICK_LIMITS, ...limits };
  }

  async onApplicationBootstrap(): Promise<void> {
    // `singleton`: one tick runs at a time, also with several workers. No retries: the next minute is the retry.
    await this.boss.createQueue(SCHEDULER_TICK, { policy: 'singleton' });
    await this.boss.updateQueue(SCHEDULER_TICK, {
      retryLimit: 0,
      expireInSeconds: TICK_EXPIRE_SECONDS,
    });
    await this.boss.work(SCHEDULER_TICK, ([job]) =>
      job
        ? withJobSpan(SCHEDULER_TICK, job, async () => void (await this.run(job.signal)))
        : Promise.resolve(),
    );
    await this.boss.schedule(SCHEDULER_TICK, TICK_SCHEDULE, null, { tz: 'Africa/Cairo' });
  }

  /**
   * One tick over the tenants with runs due, the one waiting longest first. A run whose handler fails stays due and the
   * others go on; a tenant that fails does not stop the others, but then the tick fails.
   */
  async run(signal?: AbortSignal): Promise<TickResult> {
    const stop = AbortSignal.any([
      AbortSignal.timeout(this.limits.budgetMs),
      ...(signal ? [signal] : []),
    ]);
    const now = this.clock();
    const kinds = [...this.handlers.keys()];
    const result: TickResult = { started: 0, skipped: 0, failed: 0 };
    let failedTenants = 0;
    for (const tenantId of await dueRunTenants(this.ops, now, kinds)) {
      if (stop.aborted) break;
      try {
        await this.app.withTenant({ tenantId }, async (tx) => {
          const runs = await takeDueRuns(tx, { now, kinds, limit: this.limits.perTenant });
          for (const run of runs) await this.start(tx, run, now, result);
        });
      } catch (error) {
        failedTenants++;
        this.log.error('The scheduled runs of a tenant could not be started', {
          tenant_id: tenantId,
          error,
        });
      }
    }
    if (stop.aborted) result.stopped = true;
    if (result.started + result.skipped + result.failed > 0 || result.stopped) {
      this.log.info('Scheduled runs started', {
        count: result.started,
        ...(result.stopped && { code: 'stopped' }),
      });
    }
    if (failedTenants > 0) throw new Error(`${failedTenants} tenants could not be scheduled`);
    return result;
  }

  /** One run, in a savepoint: a handler that fails undoes only its own run. */
  private async start(tx: Transaction, run: DueRun, now: Date, result: TickResult) {
    const handler = this.handlers.get(run.kind);
    if (!handler) return;
    try {
      await tx.transaction(async (savepoint) => {
        const plan = await handler.plan(run, savepoint, now);
        const dueAt = plan.dueAt ?? run.nextRunAt;
        if (plan.job) {
          await this.boss.send(plan.job.name, plan.job.data, {
            singletonKey: `${run.id}:${dueAt.toISOString()}`,
            db: fromDrizzle(savepoint, sql),
          });
        }
        await advanceRun(savepoint, run, { next: plan.next, ranAt: plan.job ? dueAt : null });
        if (plan.job) result.started++;
        else {
          result.skipped++;
          this.log.info('A scheduled run was skipped', {
            tenant_id: run.tenantId,
            component: run.kind,
            code: plan.skipped ?? 'none',
          });
        }
      });
    } catch (error) {
      result.failed++;
      this.log.error('A scheduled run could not be started', {
        tenant_id: run.tenantId,
        component: run.kind,
        error,
      });
    }
  }
}
