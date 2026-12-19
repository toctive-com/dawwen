// SPDX-License-Identifier: AGPL-3.0-only
import { type DynamicModule, Module } from '@nestjs/common';
import { BossModule } from './boss.module.js';
import type { Env } from './env.js';

@Module({})
export class WorkerModule {
  static forRoot(env: Env): DynamicModule {
    return { module: WorkerModule, imports: [BossModule.forRoot(env.DATABASE_URL)] };
  }
}
