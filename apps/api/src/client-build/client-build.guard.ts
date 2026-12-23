// SPDX-License-Identifier: AGPL-3.0-only
import { buildIdSchema, CLIENT_BUILD_HEADER, isTooOld, type OldestBuilds } from '@dawwen/core';
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ApiError } from '../problem/api-error.js';

/** The `MIN_CLIENT_BUILD_*` of the environment, for the guard as a provider. */
export const OLDEST_BUILDS = Symbol('OLDEST_BUILDS');

/**
 * For the upload of commands and the token for sync: refuses an app that is too old before anything runs, so that it keeps
 * its commands until the update (02-architecture §3.4 rule 15). It looks at the app that sends the request. An updated app
 * may upload commands that an older build made.
 */
@Injectable()
export class ClientBuildGuard implements CanActivate {
  constructor(@Inject(OLDEST_BUILDS) private readonly oldest: OldestBuilds) {}

  canActivate(context: ExecutionContext): boolean {
    const { headers } = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    const build = buildIdSchema.safeParse(headers[CLIENT_BUILD_HEADER]);
    if (!build.success) throw new ApiError('E_INVALID_REQUEST', { fields: [CLIENT_BUILD_HEADER] });
    if (isTooOld(build.data, this.oldest)) throw new ApiError('E_CLIENT_TOO_OLD');
    return true;
  }
}
