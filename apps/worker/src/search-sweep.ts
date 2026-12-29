// SPDX-License-Identifier: AGPL-3.0-only
// `search.dirty_sweep` (02-architecture §2.1 *Text search*): rewrites the search index of items whose marks no commit
// took on, such as those past the cap of a large rename in a tenant that then goes quiet, and reports the backlog that
// the `SearchIndexBehind` alert reads (infra/alerts/app.rules.yaml).
import {
  type Database,
  noteSearchSwept,
  searchBacklog,
  type SearchBacklog,
  sweepSearchDirty,
} from '@dawwen/db';
import { type Logger, measure, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { DEAD_LETTERS } from './nightly.js';

export const SEARCH_SWEEP = 'search.dirty_sweep';

/**
 * Every minute, the finest step of a pg-boss schedule. An idle run is one read of `search_dirty`, which is empty or
 * nearly so whenever requests keep up.
 */
export const SCHEDULE = '* * * * *';

export interface SweepLimits {
  /** Items per tenant and run, so one tenant's rename never takes a whole run. */
  perTenant: number;
  /**
   * Items per run over all tenants. One rewrite takes a few milliseconds (one item, its texts capped by
   * `MAX_INDEXED_CHARS`), so 6,000 take about half a minute.
   */
  perRun: number;
  /** The least a tenant gets in one pass, so a run with very many tenants does not spend itself on reads. */
  minShare: number;
  /** A run stops between items after this long, and leaves the rest for the next one, well within `EXPIRE_SECONDS`. */
  budgetMs: number;
  /** Lock timeouts in a row after which a run leaves a tenant whose items commands hold. */
  maxLockTimeouts: number;
}

export const LIMITS: SweepLimits = {
  perTenant: 500,
  perRun: 6000,
  minShare: 50,
  budgetMs: 240_000,
  maxLockTimeouts: 5,
};
const TRIES = { retryLimit: 2, retryDelay: 30, retryBackoff: true } as const;
/** pg-boss fails a run that takes longer and aborts its `signal`; the budget ends it sooner. */
export const EXPIRE_SECONDS = 300;

export interface SearchSweepRun {
  /** Items rewritten. */
  count: number;
  /** Items whose rewrite failed; they keep their marks. */
  failed: number;
  /** The run ran out of time, or pg-boss aborted it, with marks left. */
  stopped?: true;
}

export class SearchSweep implements OnApplicationBootstrap {
  private readonly limits: SweepLimits;

  constructor(
    private readonly boss: PgBoss,
    /** Rewrites per tenant, under its row-level security. */
    private readonly app: Database,
    /** Finds the tenants with marks. */
    private readonly ops: Database,
    private readonly log: Logger,
    limits: Partial<SweepLimits> = {},
  ) {
    this.limits = { ...LIMITS, ...limits };
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    // `stately`: one run at a time, also with several workers, and at most one waiting behind it, so runs that take
    // longer than the minute never pile up.
    await this.boss.createQueue(SEARCH_SWEEP, { policy: 'stately' });
    await this.boss.updateQueue(SEARCH_SWEEP, {
      ...TRIES,
      expireInSeconds: EXPIRE_SECONDS,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work(SEARCH_SWEEP, ([job]) =>
      job
        ? withJobSpan(SEARCH_SWEEP, job, async () => void (await this.run(job.signal)))
        : Promise.resolve(),
    );
    await this.boss.schedule(SEARCH_SWEEP, SCHEDULE, null, { tz: 'Africa/Cairo' });
  }

  /**
   * One run over the tenants with marks. The room of the run is shared evenly among them, the share of a tenant
   * without more marks going to the others, so every tenant moves on in every run while there are at most
   * `perRun / minShare` of them. An item that fails keeps its mark and the run goes on; a tenant whose marks cannot
   * be read does not stop the others, but then the run fails, to be tried again. With more than `perRun / minShare`
   * tenants, those served longest ago go first (`search_sweeps`), so each is served at least every
   * ⌈n / (perRun / minShare)⌉ runs, whichever worker runs them.
   */
  async run(signal?: AbortSignal): Promise<SearchSweepRun> {
    const { perTenant, perRun, minShare, budgetMs, maxLockTimeouts } = this.limits;
    const stop = AbortSignal.any([AbortSignal.timeout(budgetMs), ...(signal ? [signal] : [])]);
    const backlog = await searchBacklog(this.ops);
    // Also at the start: a run that then fails or hangs still shows how old the backlog is.
    this.report(backlog);
    const done = new Map<string, number>();
    let room = perRun;
    let count = 0;
    let failed = 0;
    let failedTenants = 0;
    // Served longest ago first, then the oldest mark (`searchBacklog`).
    let active = backlog.map(({ tenantId }) => tenantId);
    while (room > 0 && active.length > 0 && !stop.aborted) {
      const share = Math.max(minShare, Math.floor(room / active.length));
      const more: string[] = [];
      for (const tenantId of active) {
        if (room <= 0 || stop.aborted) break;
        const limit = Math.min(share, perTenant - (done.get(tenantId) ?? 0), room);
        if (!done.has(tenantId)) {
          done.set(tenantId, 0);
          await this.noteSwept(tenantId);
        }
        try {
          const result = await sweepSearchDirty(this.app, tenantId, {
            limit,
            maxLockTimeouts,
            signal: stop,
            onError: (error) =>
              this.log.warn('A search index rewrite failed', { tenant_id: tenantId, error }),
          });
          const used = result.refreshed + result.failed;
          done.set(tenantId, (done.get(tenantId) ?? 0) + used);
          room -= used;
          count += result.refreshed;
          failed += result.failed;
          // It used its whole share, so more marks may wait.
          if (used === limit && !result.stopped && (done.get(tenantId) ?? 0) < perTenant) {
            more.push(tenantId);
          }
        } catch (error) {
          failedTenants++;
          this.log.error('The search index of a tenant could not be swept', {
            tenant_id: tenantId,
            error,
          });
        }
      }
      active = more;
    }
    // What is left after the run: the alert fires when this stays old.
    this.report(await searchBacklog(this.ops));
    const stopped = stop.aborted;
    this.log.info('Search index swept', { count, ...(stopped && { code: 'stopped' }) });
    if (failedTenants > 0) throw new Error(`${failedTenants} tenants could not be swept`);
    return { count, failed, ...(stopped && { stopped }) };
  }

  /**
   * Before a tenant's first share of the run, also when the share then fails: the next runs serve the tenants left out
   * first. Its own failure only costs the tenant its turn.
   */
  private async noteSwept(tenantId: string) {
    try {
      await noteSearchSwept(this.app, tenantId);
    } catch (error) {
      this.log.warn('A search sweep could not be noted', { tenant_id: tenantId, error });
    }
  }

  private report(backlog: readonly SearchBacklog[]) {
    measure.searchBacklog({
      marks: backlog.reduce((sum, tenant) => sum + tenant.marks, 0),
      oldest_seconds: Math.max(0, ...backlog.map((tenant) => tenant.oldestSeconds)),
    });
  }
}
