// SPDX-License-Identifier: AGPL-3.0-only
import { type DynamicModule, Module } from '@nestjs/common';
import { type AuthOptions, CLOCK, MAILER, TOKEN_KEYS } from './auth.options.js';
import { JwksController } from './jwks.controller.js';

/** Sign-in, sessions and tokens (02-architecture §4.2). Our own module: SPIKE-03 rejected Better Auth. */
@Module({})
export class AuthModule {
  static forRoot({ keys, mailer, clock }: AuthOptions): DynamicModule {
    return {
      module: AuthModule,
      controllers: [JwksController],
      providers: [
        { provide: TOKEN_KEYS, useValue: keys },
        { provide: MAILER, useValue: mailer },
        { provide: CLOCK, useValue: clock },
      ],
      exports: [TOKEN_KEYS, MAILER, CLOCK],
    };
  }
}
