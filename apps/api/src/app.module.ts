// SPDX-License-Identifier: AGPL-3.0-only
import type { OldestBuilds } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { ClientBuildGuard, OLDEST_BUILDS } from './client-build/client-build.guard.js';
import { HealthModule } from './health/health.module.js';
import { SESSION_RESOLVER, SessionGuard, type SessionResolver } from './session/session.js';
import { SyncModule } from './sync/sync.module.js';

export interface AppOptions {
  database: Database;
  sessions: SessionResolver;
  oldestBuilds: OldestBuilds;
}

/** What the guards of every module need. */
@Global()
@Module({})
class RequestModule {
  static forRoot({ sessions, oldestBuilds }: Omit<AppOptions, 'database'>): DynamicModule {
    const providers = [
      { provide: SESSION_RESOLVER, useValue: sessions },
      { provide: OLDEST_BUILDS, useValue: oldestBuilds },
      SessionGuard,
      ClientBuildGuard,
    ];
    return { module: RequestModule, providers, exports: providers };
  }
}

@Module({})
export class AppModule {
  static forRoot({ database, ...request }: AppOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [RequestModule.forRoot(request), HealthModule, SyncModule.forRoot(database)],
      providers: [
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
      ],
    };
  }
}
