// SPDX-License-Identifier: AGPL-3.0-only
// Materializes the nudge runs of a user (E3 F3.7 Behavior 2, 02-architecture §7.2, T3.7-02): one `scheduled_runs` row
// per registered trigger (kind `nudge`, rule_id = the `nudge_rules` id of the kind, `payload.kind` the kind) whose
// `next_run_at` is the next due time in UTC from the user's zone, work days and prayer holds. It runs
//   - per user as `nudge.materialize`, sent by a `settings.update` that moved the clock (zone, city, religious switch,
//     work days, prayer settings; packages/db commands/nudge-clock.ts), so a change counts before the next run;
//   - for every user as `nudge.materialize_sweep`, when the worker starts and every hour: new accounts, triggers added
//     by a deploy, and zone rules that changed with the runtime's time-zone data.
//
// The rule of a kind is the trigger's default until `nudge_rules` exists (02 §2.8): the table, its per-kind toggles and
// schedules arrive with the nudge settings (T3.7-07). Its ids are deterministic, so the rows written here already name
// the rule they will have.
//
// Idempotent and safe beside the tick: a row whose time is unchanged is not written; the time is read only once the
// rows are locked, a row that is due already is left to the tick, and no time at or before `last_run_at` is written
// (so a recompute never drops or repeats a run); the settings are read `FOR SHARE` first, then the rows locked in id
// order, and the tick never waits for a lock (`SKIP LOCKED`), so two materializers and a tick cannot deadlock; every
// write raises `lock_version`, so a tick that read the row before does not move it back. The sweep is one pass over
// every user, not batched or checkpointed: enough for now, to revisit as tenants grow.
import { deterministicId, nextNudgeRunAt, nudgeRuleId, SYSTEM_TENANT_ID } from '@dawwen/core';
import {
  type Database,
  NUDGE_MATERIALIZE,
  type NudgeMaterializeJob,
  schema,
  SENT_QUEUES,
  type Transaction,
} from '@dawwen/db';
import { type Logger, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { DEAD_LETTERS } from '../nightly.js';
import { triggerOf } from './evaluate.js';
import type { TriggerRegistry } from './registry.js';
import { userClock } from './schedule.js';

export const NUDGE_MATERIALIZE_SWEEP = 'nudge.materialize_sweep';
/** Every hour, at a minute the other hourly jobs do not use. */
const SWEEP_SCHEDULE = '17 * * * *';

const TRIES = { retryLimit: 2, retryDelay: 30, retryBackoff: true } as const;

export const materializeJobSchema = z.object({ tenant_id: z.uuid(), user_id: z.uuid() });

export interface MaterializeResult {
  /** Rows written for the first time (with a time: a kind that runs on no day stays without one). */
  created: number;
  /** Rows whose time changed. */
  moved: number;
  /** Rows stopped because no trigger serves them any more. */
  stopped: number;
}

const runs = schema.scheduled_runs;

/**
 * Writes the nudge runs of one user, in the transaction of the user's tenant. Returns what changed; a second call with
 * the same settings changes nothing. `clock` is read once the rows are locked: a tick that held a row and fired it
 * has moved it by then, and the time read before the wait would put the fired run back.
 */
export async function materializeNudgeRuns(
  tx: Transaction,
  {
    tenantId,
    userId,
    clock: time,
    registry,
  }: {
    tenantId: string;
    userId: string;
    clock: () => Date;
    registry: TriggerRegistry;
  },
): Promise<MaterializeResult> {
  const result: MaterializeResult = { created: 0, moved: 0, stopped: 0 };
  // First, and held to the end: a settings change in progress is waited for (`userClock`). Lock order: settings, then
  // runs; the tick reads settings without a lock and takes runs `SKIP LOCKED`, so nothing waits in a circle.
  const clock = await userClock(tx, userId, { lock: true });
  const kinds = registry.kinds().sort();
  const created = new Set<string>();
  if (kinds.length > 0) {
    // In the order of the kinds: two materializers that insert the same rows wait for each other, never in a circle.
    const inserted = await tx
      .insert(runs)
      .values(
        kinds.map((kind) => ({
          // Of the user and kind, like the rule: a row written again after a purge has the same id.
          id: deterministicId(tenantId, 'scheduled_runs', userId, 'nudge', kind),
          tenant_id: tenantId,
          user_id: userId,
          rule_id: nudgeRuleId(tenantId, userId, kind),
          kind: 'nudge' as const,
          payload: { kind },
        })),
      )
      .onConflictDoNothing()
      .returning({ id: runs.id });
    for (const { id } of inserted) created.add(id);
  }

  const rows = await tx
    .select()
    .from(runs)
    .where(and(eq(runs.user_id, userId), eq(runs.kind, 'nudge')))
    .orderBy(asc(runs.id))
    .for('update');
  const now = time();
  for (const row of rows) {
    const trigger = triggerOf(registry, {
      tenantId,
      userId,
      ruleId: row.rule_id,
      payload: row.payload,
    });
    let next: Date | null;
    if (!trigger) next = null;
    // Due already: the tick takes it and computes its next time with this clock.
    else if (row.next_run_at && row.next_run_at <= now) continue;
    // After the last run too: a time at or before it would fire that run again.
    else next = nextNudgeRunAt(trigger.schedule, latest(now, row.last_run_at), clock);
    if ((row.next_run_at?.getTime() ?? null) === (next?.getTime() ?? null)) continue;
    await tx
      .update(runs)
      .set({ next_run_at: next, lock_version: sql`${runs.lock_version} + 1` })
      .where(eq(runs.id, row.id));
    if (!trigger) result.stopped++;
    else if (created.has(row.id)) result.created++;
    else result.moved++;
  }
  return result;
}

const latest = (now: Date, lastRun: Date | null) => (lastRun && lastRun > now ? lastRun : now);

export class NudgeMaterializer implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    /** Writes per tenant, under its row-level security. */
    private readonly app: Database,
    /** Lists the tenants for the sweep. */
    private readonly ops: Database,
    private readonly log: Logger,
    private readonly clock: () => Date,
    private readonly registry: TriggerRegistry,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    // The senders' policy (`SENT_QUEUES`): per user one job waiting and one running.
    await this.boss.createQueue(NUDGE_MATERIALIZE, SENT_QUEUES[NUDGE_MATERIALIZE]);
    await this.boss.updateQueue(NUDGE_MATERIALIZE, {
      ...TRIES,
      expireInSeconds: 60,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work(NUDGE_MATERIALIZE, ([job]) =>
      job
        ? withJobSpan(NUDGE_MATERIALIZE, job, async () => void (await this.user(job.data)))
        : Promise.resolve(),
    );
    // `singleton`: one sweep at a time, also with several workers.
    await this.boss.createQueue(NUDGE_MATERIALIZE_SWEEP, { policy: 'singleton' });
    await this.boss.updateQueue(NUDGE_MATERIALIZE_SWEEP, {
      retryLimit: 0,
      expireInSeconds: 3000,
    });
    await this.boss.work(NUDGE_MATERIALIZE_SWEEP, ([job]) =>
      job
        ? withJobSpan(NUDGE_MATERIALIZE_SWEEP, job, async () => void (await this.sweep()))
        : Promise.resolve(),
    );
    await this.boss.schedule(NUDGE_MATERIALIZE_SWEEP, SWEEP_SCHEDULE, null, {
      tz: 'Africa/Cairo',
    });
    // Now as well: a deploy may have added triggers.
    await this.boss.send(NUDGE_MATERIALIZE_SWEEP, {}, { singletonKey: 'boot' });
  }

  /** `nudge.materialize`: the runs of one user, with the settings as they are when the job runs. */
  async user(data: unknown): Promise<MaterializeResult> {
    const job: NudgeMaterializeJob = materializeJobSchema.parse(data);
    const scope = { tenantId: job.tenant_id, userId: job.user_id };
    const result = await this.app.withTenant(scope, (tx) =>
      materializeNudgeRuns(tx, { ...scope, clock: this.clock, registry: this.registry }),
    );
    this.log.info('Nudge runs materialized', {
      tenant_id: job.tenant_id,
      count: result.created + result.moved + result.stopped,
    });
    return result;
  }

  /**
   * Every user of every tenant, each in a transaction of its own: a user that fails is logged and the others go on.
   * Returns the number of users that failed.
   */
  async sweep(): Promise<{ users: number; failed: number }> {
    const tenants = await this.ops.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
      tx
        .select({ id: schema.tenants.id })
        .from(schema.tenants)
        .where(ne(schema.tenants.id, SYSTEM_TENANT_ID))
        .orderBy(asc(schema.tenants.id)),
    );
    let [users, failed] = [0, 0];
    for (const { id: tenantId } of tenants) {
      const owners = await this.app.withTenant({ tenantId }, (tx) =>
        tx
          .select({ userId: schema.user_settings.user_id })
          .from(schema.user_settings)
          .orderBy(asc(schema.user_settings.user_id)),
      );
      for (const { userId } of owners) {
        users++;
        try {
          await this.app.withTenant({ tenantId, userId }, (tx) =>
            materializeNudgeRuns(tx, {
              tenantId,
              userId,
              clock: this.clock,
              registry: this.registry,
            }),
          );
        } catch (error) {
          failed++;
          this.log.error('The nudge runs of a user could not be materialized', {
            tenant_id: tenantId,
            error,
          });
        }
      }
    }
    this.log.info('Nudge runs swept', { count: users });
    return { users, failed };
  }
}
