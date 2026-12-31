// SPDX-License-Identifier: AGPL-3.0-only
import { getRandomValues } from 'node:crypto';
import { createIdGenerator } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { type DynamicModule, Module } from '@nestjs/common';
import { CLOCK } from '../auth/auth.options.js';
import { DATABASE } from '../database/database.module.js';
import { SpeechController } from './speech.controller.js';
import { type SpeechOptions, SpeechService } from './speech.service.js';

/** `/v1/ai/speech-providers` (F0.9, T0.9-09). */
@Module({})
export class SpeechModule {
  static forRoot(options: SpeechOptions = {}): DynamicModule {
    return {
      module: SpeechModule,
      controllers: [SpeechController],
      providers: [
        {
          provide: SpeechService,
          inject: [DATABASE, CLOCK],
          useFactory: (db: Database, clock: () => Date) =>
            new SpeechService(db, {
              ...options,
              clock,
              newId: createIdGenerator({
                now: Date.now,
                randomBytes: (length) => getRandomValues(new Uint8Array(length)),
              }),
            }),
        },
      ],
    };
  }
}
