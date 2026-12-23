// SPDX-License-Identifier: AGPL-3.0-only
import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { AuthModule } from './auth/auth.module.js';
import type { AuthOptions } from './auth/auth.options.js';
import { HealthModule } from './health/health.module.js';

@Module({})
export class AppModule {
  /** `controllers`: for tests only, such as a route behind `@StepUp`. */
  static forRoot(auth: AuthOptions, controllers: Type[] = []): DynamicModule {
    return {
      module: AppModule,
      imports: [HealthModule, AuthModule.forRoot(auth)],
      controllers,
      providers: [
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
      ],
    };
  }
}
