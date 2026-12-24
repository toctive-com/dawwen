// SPDX-License-Identifier: AGPL-3.0-only
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { measure } from '@dawwen/observability';
import { ApiError } from '../problem/api-error.js';
import { PROBE_PREFIX, ProbeCredentials, type ProbeClaims, type ProbeRefusal } from './probe.js';

/** The metadata key of `@AllowProbe`, for the cross-tenant route suite. */
export const ALLOW_PROBE = 'dawwen:allow-probe';

/**
 * Lets the probe credential call this route (06-quality §2.7.1). The allow-list: health, sync-token issuance, capture
 * create, upload and status, and the agent turn of the T0.8-17 probe. Each of those routes adds it when it is built.
 */
export const AllowProbe = () => SetMetadata(ALLOW_PROBE, true);

interface ProbeRequest {
  url: string;
  headers: Record<string, string | string[] | undefined>;
  routeOptions?: { url?: string };
  auth?: ProbeClaims | object;
}

/** Credentials that no longer work are a 401, like an expired token; the wrong route or tenant is a 403. */
const STATUS: Record<ProbeRefusal, 'E_FORBIDDEN' | 'E_UNAUTHENTICATED'> = {
  route: 'E_FORBIDDEN',
  not_synthetic: 'E_FORBIDDEN',
  expired: 'E_UNAUTHENTICATED',
  rotated: 'E_UNAUTHENTICATED',
  disabled: 'E_UNAUTHENTICATED',
};

/**
 * Runs before every route. A request with the probe credential passes only on a route with `@AllowProbe()`, and only
 * with a valid credential of a synthetic tenant; every refusal writes `device.probe_credential_rejected`. Other requests
 * pass untouched, to the guards of their route.
 */
@Injectable()
export class ProbeGate implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ProbeCredentials) private readonly probes: ProbeCredentials,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<ProbeRequest>();
    const value = request.headers.authorization;
    const token = typeof value === 'string' ? /^Bearer (dwp_[\w-]+)$/.exec(value)?.[1] : undefined;
    if (!token?.startsWith(PROBE_PREFIX)) return true;

    const route = request.routeOptions?.url ?? request.url.split('?')[0] ?? '';
    const allowed = this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_PROBE, [
      context.getHandler(),
      context.getClass(),
    ]);
    const check = await this.probes.check(token);
    if (check.kind === 'unknown') {
      measure.probeUse({ route, outcome: 'failed' });
      throw new ApiError('E_UNAUTHENTICATED');
    }
    const reason = check.kind === 'refused' ? check.reason : allowed ? undefined : 'route';
    if (reason) {
      await this.probes.reject(check.claims, reason, route);
      measure.probeUse({ route, outcome: 'failed' });
      throw new ApiError(STATUS[reason]);
    }
    await this.probes.use(check.claims);
    measure.probeUse({ route, outcome: 'done' });
    request.auth = check.claims;
    return true;
  }
}
