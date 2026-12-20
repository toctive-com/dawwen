// SPDX-License-Identifier: AGPL-3.0-only
import { type Database, sweepWindows } from '@dawwen/db';
import { type Logger, measure, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';

export const WINDOW_SWEEP = 'sync.window_sweep';
/** Where a job goes after its last try. Anything that waits here needs a person (02-architecture §6.1). */
export const DEAD_LETTERS = 'dead_letters';
/** Long enough to survive a holiday; pg-boss would delete them after 14 days. */
const DEAD_LETTER_DAYS = 90;

const THREE_TRIES = { retryLimit: 2, retryDelay: 60, retryBackoff: true } as const;

/** The jobs that keep data in order while people sleep. They run as `dawwen_ops`. */
export class NightlyJobs implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    private readonly ops: Database,
    private readonly log: Logger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    await this.boss.updateQueue(DEAD_LETTERS, { retentionSeconds: DEAD_LETTER_DAYS * 86_400 });
    // `singleton`: one runs at a time, also with several workers.
    await this.boss.createQueue(WINDOW_SWEEP, { policy: 'singleton' });
    const options = { ...THREE_TRIES, expireInSeconds: 3600, deadLetter: DEAD_LETTERS };
    await this.boss.updateQueue(WINDOW_SWEEP, options);
    await this.boss.work(WINDOW_SWEEP, ([job]) =>
      job ? withJobSpan(WINDOW_SWEEP, job, () => this.sweep()) : Promise.resolve(),
    );
    await this.boss.schedule(WINDOW_SWEEP, '30 3 * * *', null, { tz: 'Africa/Cairo' });
  }

  private async sweep(): Promise<void> {
    let count = 0;
    await sweepWindows(this.ops, {
      now: new Date(),
      onBatch: (table, rows) => {
        count += rows;
        measure.windowFlips({ table, rows });
      },
    });
    this.log.info('Windows swept', { count });
  }
}
