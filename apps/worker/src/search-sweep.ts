// SPDX-License-Identifier: AGPL-3.0-only
// `search.dirty_sweep` (02-architecture §2.1 *Text search*): rewrites the search index of items whose marks no commit
// took on, such as those past the cap of a large rename in a tenant that then goes quiet, and reports the backlog that
// the `SearchIndexBehind` alert reads (infra/alerts/app.rules.yaml).
import { type Database, searchBacklog, sweepSearchDirty } from '@dawwen/db';
import { type Logger, measure, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { DEAD_LETTERS } from './nightly.js';

export const SEARCH_SWEEP = 'search.dirty_sweep';

/**
 * Every minute, the finest step of a pg-boss schedule: a tenant that went quiet is found by its new words within about
 * a minute. An idle run is one read of `search_dirty`, which is empty or nearly so whenever requests keep up.
 */
export const SCHEDULE = '* * * * *';
/**
 * Items per tenant and run. One rewrite takes milliseconds (one item, its texts capped by `MAX_INDEXED_CHARS`), so 500
 * take a few seconds; a rename of a tag on 5,000 items is then indexed in about ten minutes without any request.
 */
export const PER_TENANT = 500;
/** Items per run over all tenants, so a run ends well within the minute; the tenants left first next time. */
export const PER_RUN = 2000;
const TRIES = { retryLimit: 2, retryDelay: 30, retryBackoff: true } as const;
/** A run that takes longer than this hangs: pg-boss fails it and the next one starts. */
const EXPIRE_SECONDS = 300;

export interface SearchSweepRun {
  /** Items rewritten. */
  count: number;
  /** Items whose rewrite failed; they keep their marks. */
  failed: number;
}

export class SearchSweep implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    /** Rewrites per tenant, under its row-level security. */
    private readonly app: Database,
    /** Finds the tenants with marks. */
    private readonly ops: Database,
    private readonly log: Logger,
    private readonly limits: { perTenant: number; perRun: number } = {
      perTenant: PER_TENANT,
      perRun: PER_RUN,
    },
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    // `singleton`: one runs at a time, also with several workers, so two never rewrite the same items.
    await this.boss.createQueue(SEARCH_SWEEP, { policy: 'singleton' });
    await this.boss.updateQueue(SEARCH_SWEEP, {
      ...TRIES,
      expireInSeconds: EXPIRE_SECONDS,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work(SEARCH_SWEEP, ([job]) =>
      job ? withJobSpan(SEARCH_SWEEP, job, async () => void (await this.run())) : Promise.resolve(),
    );
    await this.boss.schedule(SEARCH_SWEEP, SCHEDULE, null, { tz: 'Africa/Cairo' });
  }

  /**
   * One run over the tenants with marks, the longest waiting first. An item that fails keeps its mark and the run goes
   * on; a tenant whose marks cannot be read does not stop the others, but then the run fails, to be tried again.
   */
  async run(): Promise<SearchSweepRun> {
    let room = this.limits.perRun;
    let count = 0;
    let failed = 0;
    let failedTenants = 0;
    for (const { tenantId } of await searchBacklog(this.ops)) {
      if (room <= 0) break;
      try {
        const result = await sweepSearchDirty(this.app, tenantId, {
          limit: Math.min(this.limits.perTenant, room),
          onError: (error) =>
            this.log.warn('A search index rewrite failed', { tenant_id: tenantId, error }),
        });
        room -= result.refreshed + result.failed;
        count += result.refreshed;
        failed += result.failed;
      } catch (error) {
        failedTenants++;
        this.log.error('The search index of a tenant could not be swept', {
          tenant_id: tenantId,
          error,
        });
      }
    }
    // What is left after the run: the alert fires when this stays old.
    const left = await searchBacklog(this.ops);
    measure.searchBacklog({
      marks: left.reduce((sum, tenant) => sum + tenant.marks, 0),
      oldest_seconds: Math.max(0, ...left.map((tenant) => tenant.oldestSeconds)),
    });
    this.log.info('Search index swept', { count });
    if (failedTenants > 0) throw new Error(`${failedTenants} tenants could not be swept`);
    return { count, failed };
  }
}
