// SPDX-License-Identifier: AGPL-3.0-only
import type { Logger } from '@dawwen/observability';
import { type DynamicModule, Module } from '@nestjs/common';
import { BossModule } from './boss.module.js';
import type { Env } from './env.js';

@Module({})
export class WorkerModule {
  /** `onStopped` runs after the last job has finished. */
  static forRoot(
    env: Pick<Env, 'DATABASE_URL'>,
    log: Logger,
    onStopped?: () => Promise<void>,
  ): DynamicModule {
    return {
      module: WorkerModule,
      imports: [BossModule.forRoot(env.DATABASE_URL, log, onStopped)],
    };
  }
}
