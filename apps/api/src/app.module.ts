// SPDX-License-Identifier: AGPL-3.0-only
import type { AnyCommand, OldestBuilds } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { AiConfigModule, type AiOptions } from './ai-config/ai-config.module.js';
import { AuthModule } from './auth/auth.module.js';
import type { AuthOptions } from './auth/auth.options.js';
import { DatabaseModule } from './database/database.module.js';
import { type AppJobs, JobsModule } from './database/jobs.module.js';
import { DevicesModule } from './devices/devices.module.js';
import { HealthModule } from './health/health.module.js';
import { SearchModule } from './search/search.module.js';
import { SpeechModule } from './speech/speech.module.js';
import type { SpeechOptions } from './speech/speech.service.js';
import type { SearchOptions } from './search/search.service.js';
import { SyncModule } from './sync/sync.module.js';

/** What the app needs from outside. The app closes both pools when it closes. */
export interface AppOptions {
  auth: AuthOptions;
  /** Connected as `dawwen_app`. */
  database: Database;
  /** Sends the jobs of commands in their transaction (`createJobSender()` of @dawwen/db). The app stops it. */
  jobs: AppJobs;
  /** The `MIN_CLIENT_BUILD_*` of the environment. */
  oldestBuilds: OldestBuilds;
  /** The commands that uploads may run. Default: every command of the product. Tests add their own. */
  commands?: readonly AnyCommand[] | undefined;
  /** The layer of the environment and the eval scores of the AI settings. */
  ai?: AiOptions | undefined;
  /** The time limit of keyword search. Default: `SEARCH_BUDGET_MS`. */
  search?: SearchOptions | undefined;
  /** The master key of stored secrets, and the fetch of the speech connection test. */
  speech?: SpeechOptions | undefined;
}

@Module({})
export class AppModule {
  /** `controllers`: for tests only, such as a route behind `@StepUp`. */
  static forRoot(
    { auth, database, jobs, oldestBuilds, commands, ai, search, speech }: AppOptions,
    controllers: Type[] = [],
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        HealthModule,
        AuthModule.forRoot(auth),
        DatabaseModule.forRoot(database),
        JobsModule.forRoot(jobs),
        SyncModule.forRoot(oldestBuilds, commands),
        DevicesModule,
        AiConfigModule.forRoot(ai),
        SpeechModule.forRoot(speech),
        SearchModule.forRoot(search),
      ],
      controllers,
      providers: [
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
      ],
    };
  }
}
