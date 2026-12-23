// SPDX-License-Identifier: AGPL-3.0-only
// The probe credential (06-quality §2.7.1, 02-architecture §4.2): CI's smoke test, the rollback drill and the latency
// probe act as the synthetic tenant with an opaque token on a `devices` row with `scope='probe'`. Never a static API
// key, a test login or a way around sign-in.
import { type AuthDatabase, schema, type Transaction } from '@dawwen/db';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { recordEvent } from './audit.js';
import type { TokenClaims } from './keys.js';
import { hashSecret, newId, newSecret } from './secrets.js';

/** Tells the credential apart from an access token, so the API knows which check to run. */
export const PROBE_PREFIX = 'dwp_';
/** A credential lives this long; rotate it before (06-quality §2.7.1). */
export const PROBE_DAYS = 90;
/**
 * After a rotation the old credential keeps working this long, while the GitHub environments and Coolify get the new
 * one. They update at different moments, so unlike a capture credential the first use of the new one does not end it.
 */
export const OVERLAP_HOURS = 24;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const devices = schema.devices;

/** The claims of a request with the probe credential. `scope` keeps it apart from a signed-in device. */
export type ProbeClaims = TokenClaims & { scope: 'probe' };

/** Why a credential was refused. Every reason writes `device.probe_credential_rejected`. */
export type ProbeRefusal = 'route' | 'expired' | 'rotated' | 'disabled' | 'not_synthetic';

/** The operator asked for a credential where none may exist. */
export class ProbeIssueError extends Error {
  override name = 'ProbeIssueError';
}

export type ProbeCheck =
  | { kind: 'unknown' }
  | { kind: 'refused'; reason: ProbeRefusal; claims: ProbeClaims }
  | { kind: 'ok'; claims: ProbeClaims };

export class ProbeCredentials {
  constructor(
    private readonly db: AuthDatabase,
    private readonly clock: () => Date,
  ) {}

  /**
   * Issues the credential of a synthetic tenant, or rotates it when it exists. Returns the token, which is shown once:
   * only its hash is stored. Refused for a tenant that is not synthetic, here and by the database (`devices_probe_check`).
   */
  async issue(tenantId: string): Promise<{ token: string; deviceId: string; rotated: boolean }> {
    const now = this.clock();
    const token = `${PROBE_PREFIX}${newSecret()}`;
    const hash = hashSecret(token);
    return this.db.withTenant({ tenantId }, async (tx) => {
      const [tenant] = await tx
        .select({ synthetic: schema.tenants.synthetic })
        .from(schema.tenants)
        .where(eq(schema.tenants.id, tenantId));
      if (!tenant) throw new ProbeIssueError(`No tenant ${tenantId}`);
      if (!tenant.synthetic) {
        throw new ProbeIssueError(
          `Tenant ${tenantId} is not synthetic: probes only act as made-up data`,
        );
      }
      const [user] = await tx
        .select({ id: schema.users.id, locale: schema.users.locale })
        .from(schema.users)
        .where(and(eq(schema.users.role, 'owner'), eq(schema.users.status, 'active')))
        .orderBy(asc(schema.users.created_at))
        .limit(1);
      if (!user) throw new ProbeIssueError(`Tenant ${tenantId} has no active owner to act as`);

      const expires = new Date(now.getTime() + PROBE_DAYS * DAY);
      const [current] = await tx
        .select({ id: devices.id, hash: devices.credential_hash })
        .from(devices)
        .where(
          and(
            eq(devices.scope, 'probe'),
            eq(devices.user_id, user.id),
            isNull(devices.disabled_at),
          ),
        )
        .for('update');
      if (current) {
        await tx
          .update(devices)
          .set({
            credential_hash: hash,
            credential_prev_hash: current.hash,
            credential_expires_at: expires,
            credential_rotated_at: now,
          })
          .where(eq(devices.id, current.id));
      } else {
        await tx.insert(devices).values({
          id: newId(),
          tenant_id: tenantId,
          user_id: user.id,
          scope: 'probe',
          // A runner of CI or the worker: no app, no push.
          platform: 'linux',
          form_factor: 'desktop',
          locale: user.locale,
          credential_hash: hash,
          credential_expires_at: expires,
        });
      }
      const [device] = await tx
        .select({ id: devices.id })
        .from(devices)
        .where(eq(devices.credential_hash, hash));
      const deviceId = device?.id ?? '';
      await recordEvent(tx, tenantId, now, {
        kind: current ? 'device.probe_credential_rotated' : 'device.probe_credential_issued',
        outcome: 'success',
        userId: user.id,
        deviceId,
        detail: { expires_at: expires.toISOString() },
      });
      return { token, deviceId, rotated: current !== undefined };
    });
  }

  /**
   * Checks a credential, without writing. Unknown: not a probe credential. Refused: one, but not usable now, which the
   * caller records with `reject`.
   */
  async check(token: string): Promise<ProbeCheck> {
    const now = this.clock();
    const hash = hashSecret(token);
    const { rows } = await this.db.withLookup('', (tx) =>
      tx.execute<{ tenant_id: string; id: string; matched: 'current' | 'prev' }>(
        sql`SELECT tenant_id, id, matched FROM resolve_capture_credential(${hash})`,
      ),
    );
    const [found] = rows;
    if (!found) return { kind: 'unknown' };
    return this.db.withTenant({ tenantId: found.tenant_id }, async (tx) => {
      const [row] = await tx
        .select({
          scope: devices.scope,
          userId: devices.user_id,
          disabledAt: devices.disabled_at,
          expiresAt: devices.credential_expires_at,
          rotatedAt: devices.credential_rotated_at,
          synthetic: schema.tenants.synthetic,
        })
        .from(devices)
        .innerJoin(schema.tenants, eq(schema.tenants.id, devices.tenant_id))
        .where(eq(devices.id, found.id));
      // A capture credential is not a probe credential, and its routes are its own (T1.5-02).
      if (row?.scope !== 'probe') return { kind: 'unknown' };
      const claims: ProbeClaims = {
        sub: row.userId,
        tenant_id: found.tenant_id,
        device_id: found.id,
        scope: 'probe',
      };
      const reason = refusalOf(row, found.matched, now);
      return reason ? { kind: 'refused', reason, claims } : { kind: 'ok', claims };
    });
  }

  /** Marks the device as seen. Uses are counted in metrics, not in the security trail (06-quality §2.7.1). */
  async use(claims: ProbeClaims): Promise<void> {
    await this.db.withTenant({ tenantId: claims.tenant_id }, (tx) =>
      tx
        .update(devices)
        .set({ last_seen_at: this.clock() })
        .where(eq(devices.id, claims.device_id)),
    );
  }

  /** Writes the refusal in its own transaction, so that it stays when the request fails. */
  async reject(claims: ProbeClaims, reason: ProbeRefusal, route: string): Promise<void> {
    await this.db.withTenant({ tenantId: claims.tenant_id }, (tx: Transaction) =>
      recordEvent(tx, claims.tenant_id, this.clock(), {
        kind: 'device.probe_credential_rejected',
        outcome: 'blocked',
        userId: claims.sub,
        deviceId: claims.device_id,
        detail: { reason, route },
      }),
    );
  }
}

function refusalOf(
  row: {
    disabledAt: Date | null;
    expiresAt: Date | null;
    rotatedAt: Date | null;
    synthetic: boolean;
  },
  matched: 'current' | 'prev',
  now: Date,
): ProbeRefusal | undefined {
  // The database refuses such a row, and a tenant cannot stop being synthetic (T0.4-14); this check costs nothing.
  if (!row.synthetic) return 'not_synthetic';
  if (row.disabledAt) return 'disabled';
  if (!row.expiresAt || row.expiresAt <= now) return 'expired';
  if (
    matched === 'prev' &&
    (!row.rotatedAt || now.getTime() - row.rotatedAt.getTime() > OVERLAP_HOURS * HOUR)
  ) {
    return 'rotated';
  }
  return undefined;
}
