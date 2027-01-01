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
import { AiTryService, type TryOptions } from './ai-try.service.js';

export interface AiOptions extends TryOptions {
  /** `parseAiEnv(process.env)`. Default: none. */
  env?: Overrides | undefined;
  /** Default: `EVAL_SCORES` of `@dawwen/ai`. */
  scores?: EvalScores | undefined;
  /** A cost of "Try this model" that could not be recorded. Default: ignored. */
  onError?: ((error: unknown) => void) | undefined;
}

/** `GET /v1/ai/models`, `GET/PUT /v1/ai/config` (T0.9-06), `GET /v1/ai/samples`, `POST /v1/ai/try` (T0.9-08). */
@Module({})
export class AiConfigModule {
  static forRoot({
    env = {},
    scores,
    onError = () => undefined,
    ...trying
  }: AiOptions = {}): DynamicModule {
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
        {
          provide: AiTryService,
          inject: [DATABASE, CLOCK],
          useFactory: (db: Database, clock: () => Date) =>
            new AiTryService(db, { ...trying, env, clock, onError }),
        },
      ],
    };
  }
}
