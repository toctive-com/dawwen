// SPDX-License-Identifier: AGPL-3.0-only
import {
  type DynamicModule,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { PgBoss } from 'pg-boss';

/** Below the container's 75 s stop grace period (02-architecture §6.1), so running jobs can finish. */
const STOP_TIMEOUT_MS = 60_000;

/** Starts the job queue when the worker boots and drains it on shutdown. */
@Injectable()
export class BossLifecycle implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly #logger = new Logger(BossLifecycle.name);

  constructor(@Inject(PgBoss) private readonly boss: PgBoss) {}

  async onApplicationBootstrap(): Promise<void> {
    this.boss.on('error', (error: Error) => this.#logger.error(error.message, error.stack));
    await this.boss.start();
    this.#logger.log('Job queue started');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
  }
}

@Module({})
export class BossModule {
  static forRoot(connectionString: string): DynamicModule {
    return {
      module: BossModule,
      providers: [
        BossLifecycle,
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
