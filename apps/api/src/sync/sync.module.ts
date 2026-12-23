// SPDX-License-Identifier: AGPL-3.0-only
import { getRandomValues } from 'node:crypto';
import { createIdGenerator } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { applyUpload } from '@dawwen/sync/server';
import { type DynamicModule, Module } from '@nestjs/common';
import { SyncController } from './sync.controller.js';
import { UPLOADER, type Uploader } from './uploader.js';

@Module({})
export class SyncModule {
  static forRoot(database: Database): DynamicModule {
    const newId = createIdGenerator({
      now: Date.now,
      randomBytes: (length) => getRandomValues(new Uint8Array(length)),
    });
    const uploader: Uploader = {
      upload: (session, request) =>
        applyUpload({ db: database, session, now: () => new Date(), newId }, request),
    };
    return {
      module: SyncModule,
      controllers: [SyncController],
      providers: [{ provide: UPLOADER, useValue: uploader }],
    };
  }
}
