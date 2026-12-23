// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession } from '@dawwen/core';
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ApiError } from '../problem/api-error.js';
import type { TokenClaims } from './keys.js';
import type { ProbeClaims } from './probe.js';
import { SessionService } from './sessions.js';

interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  auth?: TokenClaims | ProbeClaims;
}

/**
 * For routes that need a signed-in device: an `api` access token whose device still has a live session. On a route with
 * `@AllowProbe()`, `ProbeGate` has already accepted the probe credential instead.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(SessionService) private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.auth && 'scope' in request.auth) return true;
    const value = request.headers.authorization;
    const match = typeof value === 'string' ? /^Bearer ([\w.-]+)$/.exec(value) : null;
    if (!match?.[1]) throw new ApiError('E_UNAUTHENTICATED');
    request.auth = await this.sessions.authenticate(match[1]);
    return true;
  }
}

/** The user, tenant and device of a request that passed `SessionGuard`. */
export const Auth = createParamDecorator((_: unknown, context: ExecutionContext): TokenClaims => {
  const { auth } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!auth) throw new ApiError('E_UNAUTHENTICATED');
  return auth;
});

/**
 * The signed-in device of a request that passed `SessionGuard`, as commands see it (`@dawwen/core`). Every value comes
 * from the token, never from what the device sends.
 */
export const CurrentDevice = createParamDecorator(
  (_: unknown, context: ExecutionContext): DeviceSession => {
    const { auth } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!auth) throw new ApiError('E_UNAUTHENTICATED');
    return { tenantId: auth.tenant_id, userId: auth.sub, deviceId: auth.device_id };
  },
);
