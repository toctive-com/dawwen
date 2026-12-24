// SPDX-License-Identifier: AGPL-3.0-only
import type { StepUpRule } from '@dawwen/core';
import {
  applyDecorators,
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
  SetMetadata,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiResponse } from '@nestjs/swagger';
import { mergeMap, type Observable } from 'rxjs';
import { ApiError } from '../problem/api-error.js';
import type { TokenClaims } from './keys.js';
import type { ProbeClaims } from './probe.js';
import { SessionGuard } from './session.guard.js';
import { StepUpService } from './step-up.js';

/** The metadata key of `@StepUp`, for the cross-tenant route suite that lists covered routes. */
export const STEP_UP = 'dawwen:step-up';

export interface Covered {
  rule: StepUpRule;
  /** The code of the change in the notice, such as `settings.updateSecurity`. */
  action: string;
}

/**
 * For a settings route or another covered action (02-architecture §4.2): a signed-in device that proved presence at
 * `rule` in the last 5 minutes, else `403 E_STEP_UP_REQUIRED`. After the change succeeds, the owner gets the out-of-band
 * notice. `POST /v1/commands` uses `StepUpService.require` with `stepUpOf(command, args)` instead.
 */
export const StepUp = (rule: StepUpRule, action: string) =>
  applyDecorators(
    SetMetadata(STEP_UP, { rule, action } satisfies Covered),
    UseGuards(SessionGuard),
    UseInterceptors(StepUpInterceptor),
    ApiResponse({ status: 403, description: 'E_STEP_UP_REQUIRED: prove presence, then repeat' }),
  );

@Injectable()
export class StepUpInterceptor implements NestInterceptor {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(StepUpService) private readonly stepUp: StepUpService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const covered = this.reflector.get<Covered | undefined>(STEP_UP, context.getHandler());
    if (!covered) return next.handle();
    const { auth } = context.switchToHttp().getRequest<{ auth?: TokenClaims | ProbeClaims }>();
    // A machine credential never makes a covered change.
    if (!auth || 'scope' in auth) throw new ApiError('E_FORBIDDEN');
    await this.stepUp.require(auth, covered.rule);
    return next.handle().pipe(
      mergeMap(async (result: unknown) => {
        await this.stepUp.notice(auth, covered.action);
        return result;
      }),
    );
  }
}
