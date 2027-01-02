// SPDX-License-Identifier: AGPL-3.0-only
// `agent.confirmations_expire` (E3 F3.4 Behavior 2, T3.4-02): moves the agent's tool calls that waited for the owner past
// their 24 h window to `expired`, so a card on a device stops offering an approve that the server would refuse.
//
// The state is right without it: a decision checks the window itself and expires a late call (`decideToolCall`). The
// job only keeps the rows, and so the synced cards, true to the clock. It skips a call that a decision holds
// (`SKIP LOCKED`), so an approve and the expiry never both win, and the next run takes the call if it still waits.
import { confirmationTenants, type Database, expireDueToolCalls } from '@dawwen/db';
import { type Logger, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { DEAD_LETTERS } from './nightly.js';

export const CONFIRMATIONS_EXPIRE = 'agent.confirmations_expire';

/**
 * Every five minutes: a card shows its own countdown from `expires_at`, and the confirm path refuses a late approve at
 * once, so the rows may lag the clock by a few minutes without anyone being told something false.
 */
export const SCHEDULE = '*/5 * * * *';
const TRIES = { retryLimit: 2, retryDelay: 30, retryBackoff: true } as const;
export const EXPIRE_SECONDS = 240;

export interface ExpiryLimits {
  /** Calls per transaction, so one tenant's backlog commits in small steps. */
  batch: number;
  /** A run stops between batches after this long, well within `EXPIRE_SECONDS`; the next run goes on. */
  budgetMs: number;
}

export const LIMITS: ExpiryLimits = { batch: 500, budgetMs: 180_000 };

export interface ExpiryRun {
  /** Calls expired. */
  count: number;
  /** The run ran out of time, or pg-boss aborted it, with tenants left. */
  stopped?: true;
}

export class ConfirmationExpiry implements OnApplicationBootstrap {
  private readonly limits: ExpiryLimits;

  constructor(
    private readonly boss: PgBoss,
    /** Expires per tenant, under its row-level security. */
    private readonly app: Database,
    /** Lists the tenants. */
    private readonly ops: Database,
    private readonly log: Logger,
    private readonly clock: () => Date,
    limits: Partial<ExpiryLimits> = {},
  ) {
    this.limits = { ...LIMITS, ...limits };
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    // `stately`: one run at a time, also with several workers, and at most one waiting behind it.
    await this.boss.createQueue(CONFIRMATIONS_EXPIRE, { policy: 'stately' });
    await this.boss.updateQueue(CONFIRMATIONS_EXPIRE, {
      ...TRIES,
      expireInSeconds: EXPIRE_SECONDS,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work(CONFIRMATIONS_EXPIRE, ([job]) =>
      job
        ? withJobSpan(CONFIRMATIONS_EXPIRE, job, async () => void (await this.run(job.signal)))
        : Promise.resolve(),
    );
    await this.boss.schedule(CONFIRMATIONS_EXPIRE, SCHEDULE, null, { tz: 'Africa/Cairo' });
  }

  /**
   * One run over every tenant, at one moment. A tenant that fails does not stop the others; the run then fails, to be
   * tried again. Expiring is idempotent, so a retry only finishes what is left.
   */
  async run(signal?: AbortSignal): Promise<ExpiryRun> {
    const stop = AbortSignal.any([
      AbortSignal.timeout(this.limits.budgetMs),
      ...(signal ? [signal] : []),
    ]);
    const now = this.clock();
    let count = 0;
    let failedTenants = 0;
    for (const tenantId of await confirmationTenants(this.ops)) {
      if (stop.aborted) break;
      try {
        for (let expired = this.limits.batch; expired === this.limits.batch && !stop.aborted;) {
          expired = (
            await this.app.withTenant({ tenantId }, (tx) =>
              expireDueToolCalls(tx, { now, limit: this.limits.batch }),
            )
          ).length;
          count += expired;
        }
      } catch (error) {
        failedTenants++;
        this.log.error('The confirmations of a tenant could not be expired', {
          tenant_id: tenantId,
          error,
        });
      }
    }
    const stopped = stop.aborted;
    if (count > 0 || stopped) {
      this.log.info('Confirmations expired', { count, ...(stopped && { code: 'stopped' }) });
    }
    if (failedTenants > 0) throw new Error(`${failedTenants} tenants could not be expired`);
    return { count, ...(stopped && { stopped }) };
  }
}
