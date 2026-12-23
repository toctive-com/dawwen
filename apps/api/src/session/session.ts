// SPDX-License-Identifier: AGPL-3.0-only
// Who sends a request. Sign-in (T0.4-04) provides the real resolver; until then nobody is signed in.
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { DeviceSession } from '@dawwen/core';
import { ApiError } from '../problem/api-error.js';

export interface SessionRequest {
  headers: Record<string, string | string[] | undefined>;
  session?: DeviceSession;
}

/**
 * Finds the session of a request, or undefined when there is none or it is not valid.
 *
 * SEAM for T0.4-04: the sign-in module replaces `NO_SESSIONS` with a resolver that checks the access token (02-architecture
 * §4.2). Tests pass their own resolver to `createApp()`.
 */
export interface SessionResolver {
  resolve: (request: SessionRequest) => Promise<DeviceSession | undefined>;
}

export const SESSION_RESOLVER = Symbol('SESSION_RESOLVER');

/** Until sign-in exists, every route that needs a session answers 401. */
export const NO_SESSIONS: SessionResolver = { resolve: () => Promise.resolve(undefined) };

/** Refuses a request without a session, and keeps the session for `@CurrentSession()`. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(SESSION_RESOLVER) private readonly sessions: SessionResolver) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const session = await this.sessions.resolve(request);
    if (!session) throw new ApiError('E_UNAUTHENTICATED');
    request.session = session;
    return true;
  }
}

/** The session that `SessionGuard` found. Use it only on routes behind that guard. */
export const CurrentSession = createParamDecorator(
  (_: unknown, context: ExecutionContext): DeviceSession => {
    const { session } = context.switchToHttp().getRequest<SessionRequest>();
    if (!session) throw new TypeError('The route has no SessionGuard');
    return session;
  },
);
