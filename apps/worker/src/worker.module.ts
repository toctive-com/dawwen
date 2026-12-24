// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabase } from '@dawwen/db';
import type { Logger } from '@dawwen/observability';
import { type DynamicModule, Module } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { BossModule } from './boss.module.js';
import type { Env } from './env.js';
import { NightlyJobs } from './nightly.js';
import { SpoolClient } from './sandbox/spool-client.js';
import { SpoolSweeper } from './sandbox/spool-sweeper.js';

/** The connection budget is in 02-architecture §8.1.1. */
const OPS_CONNECTIONS = 3;

@Module({})
export class WorkerModule {
  /** `onStopped` runs after the last job has finished. */
  static forRoot(
    env: Pick<Env, 'DATABASE_URL' | 'OPS_DATABASE_URL'> & Partial<Pick<Env, 'MEDIA_SPOOL_DIR'>>,
    log: Logger,
    onStopped?: () => Promise<void>,
  ): DynamicModule {
    const ops = createDatabase(env.OPS_DATABASE_URL, {
      max: OPS_CONNECTIONS,
      onError: (error) => log.warn('Idle database connection failed', { error }),
    });
    const stopped = async () => {
      await ops.close();
      await onStopped?.();
    };
    return {
      module: WorkerModule,
      imports: [BossModule.forRoot(env.DATABASE_URL, log, stopped)],
      providers: [
        {
          provide: NightlyJobs,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new NightlyJobs(boss, ops, log),
        },
        // The only way the worker opens files from outside: through the sandbox (02-architecture §8.1.2).
        {
          provide: SpoolClient,
          useValue: new SpoolClient({ spoolDir: env.MEDIA_SPOOL_DIR ?? '/spool' }),
        },
        {
          provide: SpoolSweeper,
          inject: [SpoolClient],
          useFactory: (spool: SpoolClient) => new SpoolSweeper(spool, log),
        },
      ],
    };
  }
}
