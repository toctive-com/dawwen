// SPDX-License-Identifier: AGPL-3.0-only
// `ai.budget.reconcile` (03-ai §8.2, T0.8-92): sets every tenant's `ai_budgets.spent_usd` back to the sum of its
// `ai_usage` costs, alerts on a level that the sum reaches, and reports the spend ratio per scope as the gauge that the
// `AiBudget*` and `OpsBudget*` rules read (infra/alerts/budgets.rules.yaml).
import { reconcileBudget, type SpendChange } from '@dawwen/ai';
import type { SpendScope } from '@dawwen/core';
import { type Database, spendTenants } from '@dawwen/db';
import { type Logger, measure, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { DEAD_LETTERS } from './nightly.js';

export const BUDGET_RECONCILE = 'ai.budget.reconcile';

/**
 * Every quarter of an hour: the sums are a few thousand rows a month, and the gauge must follow the spend within the
 * `for` of the alert rules. Each call adds its cost at once anyway; this repairs what a call could not write.
 */
const SCHEDULE = '*/15 * * * *';
const TRIES = { retryLimit: 2, retryDelay: 60, retryBackoff: true } as const;
/** A change of the sum by more than this share is logged as drift (F0.8-AC3 asks < 1 %). */
const DRIFT = 0.01;

/** The scopes whose spend comes from `ai_usage`. WhatsApp fees come from `whatsapp_messages` (E9). */
const AI_SCOPES: readonly SpendScope[] = ['ai', 'ops'];

export class BudgetReconcile implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    /** Reconciles per tenant: a level it reaches writes a notification. */
    private readonly app: Database,
    /** Lists the tenants. */
    private readonly ops: Database,
    private readonly log: Logger,
    private readonly clock: () => Date,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    await this.boss.createQueue(BUDGET_RECONCILE, { policy: 'singleton' });
    await this.boss.updateQueue(BUDGET_RECONCILE, {
      ...TRIES,
      expireInSeconds: 600,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work(BUDGET_RECONCILE, ([job]) =>
      job ? withJobSpan(BUDGET_RECONCILE, job, () => this.run()) : Promise.resolve(),
    );
    await this.boss.schedule(BUDGET_RECONCILE, SCHEDULE, null, { tz: 'Africa/Cairo' });
  }

  /** One run over every tenant. A tenant that fails does not stop the others; the run then fails to be tried again. */
  async run(): Promise<void> {
    const now = this.clock();
    const ratios = new Map<SpendScope, number>(AI_SCOPES.map((scope) => [scope, 0]));
    let failed = 0;
    let count = 0;
    for (const scope of AI_SCOPES) {
      for (const tenantId of await spendTenants(this.ops, scope)) {
        let changes: SpendChange[];
        try {
          changes = await reconcileBudget(this.app, tenantId, { now });
        } catch (error) {
          failed++;
          this.log.error('A budget could not be reconciled', { tenant_id: tenantId, error });
          continue;
        }
        count++;
        const current = changes.at(-1);
        if (current) {
          const ratio = current.capUsd > 0 ? current.afterUsd / current.capUsd : 1;
          ratios.set(current.scope, Math.max(ratios.get(current.scope) ?? 0, ratio));
        }
        for (const change of changes) this.reportDrift(tenantId, change);
      }
    }
    measure.budgetSpent([...ratios].map(([scope, ratio]) => ({ scope, ratio })));
    this.log.info('Budgets reconciled', { count });
    if (failed > 0) throw new Error(`${failed} budgets could not be reconciled`);
  }

  private reportDrift(tenantId: string, { scope, beforeUsd, afterUsd }: SpendChange) {
    const drift = Math.abs(afterUsd - beforeUsd);
    if (drift > DRIFT * Math.max(afterUsd, beforeUsd)) {
      // Numbers only: how far the sum the calls wrote was from the sum of the usage rows.
      this.log.warn('A budget drifted from its usage', {
        tenant_id: tenantId,
        scope,
        cost_usd: Number(drift.toFixed(6)),
      });
    }
  }
}
