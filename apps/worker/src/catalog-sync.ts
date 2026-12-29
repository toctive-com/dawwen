// SPDX-License-Identifier: AGPL-3.0-only
// The daily `ai.catalog.sync` (03-ai §1.6, T0.9-06): brings `ai_model_catalog` to OpenRouter's lists and reports the
// models of the default chains that are gone.
import { type CatalogModel, missingDefaults, readCatalog, syncCatalog } from '@dawwen/ai';
import type { Database } from '@dawwen/db';
import { type Logger, measure, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { DEAD_LETTERS } from './nightly.js';

export const CATALOG_SYNC = 'ai.catalog.sync';

/** After the window sweep, before people wake up; OpenRouter's lists change during the day, not by the minute. */
const SCHEDULE = '15 4 * * *';
/** OpenRouter can be down for a while: the last try comes about an hour later. */
const TRIES = { retryLimit: 3, retryDelay: 600, retryBackoff: true } as const;

export interface CatalogSyncOptions {
  /** For tests: OpenRouter's lists without the network. */
  fetchModels?: (() => Promise<CatalogModel[]>) | undefined;
  clock: () => Date;
}

/** Runs as `dawwen_ops`, the only role that writes the catalog. Every process refreshes its cache on the NOTIFY. */
export class CatalogSync implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    private readonly ops: Database,
    private readonly log: Logger,
    private readonly options: CatalogSyncOptions,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // Also made by the nightly jobs; whichever starts first makes it.
    await this.boss.createQueue(DEAD_LETTERS);
    await this.boss.createQueue(CATALOG_SYNC, { policy: 'singleton' });
    await this.boss.updateQueue(CATALOG_SYNC, {
      ...TRIES,
      expireInSeconds: 900,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work(CATALOG_SYNC, ([job]) =>
      job ? withJobSpan(CATALOG_SYNC, job, () => this.sync()) : Promise.resolve(),
    );
    await this.boss.schedule(CATALOG_SYNC, SCHEDULE, null, { tz: 'Africa/Cairo' });
    // A restarted worker reports what it knows at once, instead of nothing until the next sync.
    try {
      await this.check();
    } catch (error) {
      this.log.warn('The default models could not be checked', { error });
    }
  }

  /** One run. A failure of OpenRouter throws, so pg-boss tries again and the dead-letter alert follows the last try. */
  async sync(): Promise<void> {
    const now = this.options.clock();
    await syncCatalog(this.ops, {
      now,
      ...(this.options.fetchModels && { fetchModels: this.options.fetchModels }),
    });
    const count = await this.check(now);
    this.log.info('Model catalog synced', { count });
  }

  /**
   * Reports the default models that the catalog no longer offers for their task: the gauge that `DefaultModelMissing`
   * reads, and an error log line for each. Returns the size of the catalog.
   */
  async check(now = this.options.clock()): Promise<number> {
    const catalog = await readCatalog(this.ops);
    const missing = missingDefaults({ catalog, now });
    for (const { task, model, problem } of missing) {
      // A default that is gone needs a person: a PR that changes `defaults.ts` with an eval report (03-ai §6.6).
      this.log.error('A default model is gone from the catalog', {
        task_key: task,
        model_id: model,
        code: problem,
      });
    }
    measure.defaultModelsMissing(
      missing.map(({ model, problem }) => ({ model_id: model, code: problem })),
    );
    return catalog.size;
  }
}
