// SPDX-License-Identifier: AGPL-3.0-only
import { type Logger, observeQueues } from '@dawwen/observability';
import {
  type DynamicModule,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { readQueues } from './queues.js';

/** Below the container's 75 s stop grace period (02-architecture §6.1), so running jobs can finish. */
const STOP_TIMEOUT_MS = 60_000;

/** Starts the job queue when the worker boots and drains it on shutdown. */
export class BossLifecycle implements OnApplicationBootstrap, OnApplicationShutdown {
  private stopObserving = () => undefined as void;

  constructor(
    private readonly boss: PgBoss,
    private readonly log: Logger,
    private readonly onStopped?: () => Promise<void>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.boss.on('error', (error: Error) => this.log.error('Job queue error', { error }));
    await this.boss.start();
    this.stopObserving = observeQueues(
      () => readQueues(this.boss),
      (error) => this.log.warn('Queues could not be measured', { error }),
    );
    this.log.info('Job queue started');
  }

  async onApplicationShutdown(): Promise<void> {
    // The last metrics are sent after the connection to the queue is closed.
    this.stopObserving();
    await this.boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
    await this.onStopped?.();
  }
}

@Module({})
export class BossModule {
  static forRoot(
    connectionString: string,
    log: Logger,
    onStopped?: () => Promise<void>,
  ): DynamicModule {
    return {
      module: BossModule,
      providers: [
        {
          provide: BossLifecycle,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new BossLifecycle(boss, log, onStopped),
        },
        {
          provide: PgBoss,
          // The `migrate` service owns the schema; the worker's role has no DDL rights (§9.2).
          useFactory: () => new PgBoss({ connectionString, migrate: false, createSchema: false }),
        },
      ],
      exports: [PgBoss],
    };
  }
}
