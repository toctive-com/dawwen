// SPDX-License-Identifier: AGPL-3.0-only
// The daily AI cost rollups per Cairo day and the reconciliation with OpenRouter's activity (F0.8, T0.8-08).
//
// `ai.usage.rollup` writes the last days of every real tenant again from `ai_usage` each hour, so the Usage screen
// follows the day and a cost that arrives late (a cancelled stream completed by the late usage fetch, T0.8-07) is
// counted. A job with `{ day }` recomputes that one Cairo day instead.
//
// `ai.cost.reconcile` compares, once a day, the last completed UTC days of each configured OpenRouter key with the sum of
// the calls of the tenants that key pays for, stores the comparison and reports the worst drift as the gauge that
// `AiCostDrift` reads (infra/alerts/budgets.rules.yaml). Without a management key it does nothing.
import {
  type ActivitySource,
  completedUtcDays,
  type DayComparison,
  reconcileDay,
  recentCairoDays,
  rollupDay,
} from '@dawwen/ai';
import { parseIsoDate, type SpendScope } from '@dawwen/core';
import { type Database, spendTenants } from '@dawwen/db';
import { type Logger, measure, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, PgBoss } from 'pg-boss';
import { DEAD_LETTERS } from './nightly.js';

export const USAGE_ROLLUP = 'ai.usage.rollup';
export const COST_RECONCILE = 'ai.cost.reconcile';

/** Five past every hour in Cairo. */
const ROLLUP_SCHEDULE = '5 * * * *';
/** Today and the two days before: a cost completed late lands in the day of its call, which may be yesterday's. */
const ROLLUP_DAYS = 3;
/** 04:30 in Cairo: OpenRouter's UTC day closed two or three hours before. */
const RECONCILE_SCHEDULE = '30 4 * * *';
/** The last three completed UTC days: a day keeps changing while late costs arrive, and a failed run is caught up. */
const RECONCILE_DAYS = 3;
const TRIES = { retryLimit: 2, retryDelay: 60, retryBackoff: true } as const;

/** The OpenRouter keys whose activity is compared, by the scope of the tenants that use them. */
export interface CostKeys {
  activity: ActivitySource;
  /** SHA-256 of each key; a scope without a hash is not compared. */
  hashes: Partial<Record<SpendScope, string>>;
}

export interface RollupJob {
  /** `YYYY-MM-DD`, a Cairo day. Without it: the last days. */
  day?: string;
}

export class CostRollups implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    /** Writes the rollups and the comparisons, per tenant. */
    private readonly app: Database,
    /** Lists the tenants. */
    private readonly ops: Database,
    private readonly log: Logger,
    private readonly clock: () => Date,
    /** Undefined: no management key, so no reconciliation. */
    private readonly keys: CostKeys | undefined,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    for (const queue of [USAGE_ROLLUP, COST_RECONCILE]) {
      // `singleton`: one runs at a time, also with several workers, so two runs never rewrite a day together.
      await this.boss.createQueue(queue, { policy: 'singleton' });
      await this.boss.updateQueue(queue, {
        ...TRIES,
        expireInSeconds: 900,
        deadLetter: DEAD_LETTERS,
      });
    }
    await this.boss.work<RollupJob>(USAGE_ROLLUP, ([job]) =>
      job ? withJobSpan(USAGE_ROLLUP, job, () => this.rollup(job)) : Promise.resolve(),
    );
    await this.boss.schedule(USAGE_ROLLUP, ROLLUP_SCHEDULE, null, { tz: 'Africa/Cairo' });
    if (!this.keys || Object.keys(this.keys.hashes).length === 0) {
      // Removes a schedule of a former start that had a key.
      await this.boss.unschedule(COST_RECONCILE);
      this.log.info(
        'The cost reconciliation with OpenRouter is off: no management key or key hash',
      );
      return;
    }
    await this.boss.work(COST_RECONCILE, ([job]) =>
      job ? withJobSpan(COST_RECONCILE, job, () => this.reconcile()) : Promise.resolve(),
    );
    await this.boss.schedule(COST_RECONCILE, RECONCILE_SCHEDULE, null, { tz: 'Africa/Cairo' });
  }

  /** Rewrites the days of every real tenant. A tenant that fails does not stop the others; the run then fails. */
  async rollup(job: Pick<Job<RollupJob>, 'data'> = { data: {} }): Promise<void> {
    const now = this.clock();
    const day = job.data?.day;
    if (day !== undefined && !parseIsoDate(day))
      throw new Error('The day of a rollup is not YYYY-MM-DD');
    const days = day === undefined ? recentCairoDays(now, ROLLUP_DAYS) : [day];
    let [failed, rows] = [0, 0];
    // Synthetic tenants have no rollups: their spend is the `ops` budget (F0.8, T0.4-14).
    for (const tenantId of await spendTenants(this.ops, 'ai')) {
      try {
        for (const each of days) rows += (await rollupDay(this.app, tenantId, each, { now })).rows;
      } catch (error) {
        failed++;
        this.log.error('The cost rollup of a tenant failed', { tenant_id: tenantId, error });
      }
    }
    this.log.info('Cost rollups written', { count: rows });
    if (failed > 0) throw new Error(`${String(failed)} tenants could not be rolled up`);
  }

  /**
   * Compares each configured key over the last completed UTC days. The drift gauge of a scope is set only when every
   * day of it was compared: a day that could not be read may be the one that drifts, and reporting the others (or 0)
   * would clear `AiCostDrift` without anything having been checked. The scope then keeps its last value.
   */
  async reconcile(): Promise<void> {
    if (!this.keys) return;
    const now = this.clock();
    const drift: { scope: SpendScope; ratio: number }[] = [];
    let failed = 0;
    for (const [scope, keyHash] of Object.entries(this.keys.hashes) as [SpendScope, string][]) {
      const tenantIds = await spendTenants(this.ops, scope);
      let [worst, complete] = [0, true];
      for (const day of completedUtcDays(now, RECONCILE_DAYS)) {
        let rows: DayComparison[];
        try {
          rows = await reconcileDay({
            db: this.app,
            tenantIds,
            activity: this.keys.activity,
            keyHash,
            scope,
            day,
            now,
          });
        } catch (error) {
          failed++;
          complete = false;
          this.log.error('A day could not be compared with OpenRouter', { scope, error });
          continue;
        }
        const [total] = rows;
        if (total?.mismatch) worst = Math.max(worst, total.driftRatio);
        for (const row of rows.filter(({ mismatch }) => mismatch)) this.reportMismatch(row);
      }
      if (complete) drift.push({ scope, ratio: worst });
    }
    if (drift.length > 0) measure.costDrift(drift);
    if (failed > 0) throw new Error(`${String(failed)} days could not be compared with OpenRouter`);
  }

  private reportMismatch({ scope, model, driftUsd, ourCostUnknown }: DayComparison) {
    // Numbers and a model name only; the day is in ai_cost_reconciliations.
    this.log.warn('Recorded AI cost drifted from OpenRouter', {
      scope,
      model_id: model ?? 'total',
      cost_usd: driftUsd,
      count: ourCostUnknown,
    });
  }
}
