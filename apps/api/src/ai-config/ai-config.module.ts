// SPDX-License-Identifier: AGPL-3.0-only
import { getRandomValues } from 'node:crypto';
import { type EvalScores, type Overrides, readEvalScores } from '@dawwen/ai';
import { createIdGenerator } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { type DynamicModule, Module } from '@nestjs/common';
import { CLOCK } from '../auth/auth.options.js';
import { DATABASE } from '../database/database.module.js';
import { AiConfigController } from './ai-config.controller.js';
import { AiConfigService } from './ai-config.service.js';

export interface AiOptions {
  /** `parseAiEnv(process.env)`. Default: none. */
  env?: Overrides | undefined;
  /** Default: `packages/ai/eval-scores.json`. */
  scores?: EvalScores | undefined;
}

/** `GET /v1/ai/models`, `GET/PUT /v1/ai/config` (02-architecture §4.1, T0.9-06). */
@Module({})
export class AiConfigModule {
  static forRoot({ env = {}, scores }: AiOptions = {}): DynamicModule {
    return {
      module: AiConfigModule,
      controllers: [AiConfigController],
      providers: [
        {
          provide: AiConfigService,
          inject: [DATABASE, CLOCK],
          useFactory: (db: Database, clock: () => Date) =>
            new AiConfigService(db, {
              env,
              scores: scores ?? readEvalScores(),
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
