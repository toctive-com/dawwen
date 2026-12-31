// SPDX-License-Identifier: AGPL-3.0-only
import { getRandomValues } from 'node:crypto';
import { type AnyCommand, createIdGenerator, type OldestBuilds } from '@dawwen/core';
import type { Database, JobQueue } from '@dawwen/db';
import { applyUpload } from '@dawwen/sync/server';
import { type DynamicModule, Module } from '@nestjs/common';
import { ClientBuildGuard, OLDEST_BUILDS } from '../client-build/client-build.guard.js';
import { DATABASE } from '../database/database.module.js';
import { JOBS } from '../database/jobs.module.js';
import { SyncController } from './sync.controller.js';
import { UPLOADER, type Uploader } from './uploader.js';

/** The upload of commands (02-architecture §3.4). The session comes from the global `AuthModule`. */
@Module({})
export class SyncModule {
  static forRoot(oldestBuilds: OldestBuilds, commands?: readonly AnyCommand[]): DynamicModule {
    const newId = createIdGenerator({
      now: Date.now,
      randomBytes: (length) => getRandomValues(new Uint8Array(length)),
    });
    return {
      module: SyncModule,
      controllers: [SyncController],
      providers: [
        { provide: OLDEST_BUILDS, useValue: oldestBuilds },
        ClientBuildGuard,
        {
          provide: UPLOADER,
          inject: [DATABASE, JOBS],
          useFactory: (db: Database, jobs: JobQueue): Uploader => ({
            upload: (session, request) =>
              applyUpload(
                { db, session, now: () => new Date(), newId, jobs, ...(commands && { commands }) },
                request,
              ),
          }),
        },
      ],
    };
  }
}
