// SPDX-License-Identifier: AGPL-3.0-only
// Device sessions (02-architecture §4.2): a 10-minute access token and an opaque refresh token that lives 60 days,
// changes at each use, and revokes the device's sessions when an old one comes back.
import { type devicePlatformSchema, type formFactorSchema, type localeSchema } from '@dawwen/core';
import { type AuthDatabase, schema, type Transaction } from '@dawwen/db';
import { and, eq, exists, gt, isNull, ne, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { ApiError } from '../problem/api-error.js';
import type { Logger } from '@dawwen/observability';
import type { OwnerAlerts } from './alerts.js';
import { recordEvent } from './audit.js';
import { type TokenClaims, TOKEN_SECONDS, type TokenKeys } from './keys.js';
import { noPushes, type SecurityPushes } from './push.js';
import { type Hasher, hashSecret, newId, newSecret, sameHash } from './secrets.js';

/** A refresh token stays valid this long after its last use. */
export const REFRESH_DAYS = 60;
/** Two refreshes that race after a resume both succeed if the second comes this soon after the first (F0.4). */
export const GRACE_SECONDS = 30;
/**
 * How long the devices screen keeps listing a device that is signed out, after it was last seen: three times the refresh
 * lifetime, so a phone stolen and kept offline until its refresh token expired can still be revoked: if it comes back
 * with that token, even expired, the refresh answers `wipe: true` (`rotate` reads `disabled_at` first).
 */
export const SIGNED_OUT_LIST_DAYS = 180;
/** How long the one-tap revoke of a new-device alert works. */
export const REVOKE_DAYS = 7;

const DAY = 86_400_000;

export interface DeviceInput {
  /** The id the API gave this device at an earlier sign-in. Unknown or revoked ids get a new device. */
  id?: string | undefined;
  platform: z.infer<typeof devicePlatformSchema>;
  form_factor: z.infer<typeof formFactorSchema>;
  app_version?: string | undefined;
  locale: z.infer<typeof localeSchema>;
}

/** Who is asking: the address is only kept as a keyed hash. */
export interface Requester {
  ip: string;
  userAgent?: string | undefined;
}

export interface SessionTokens {
  access_token: string;
  /** Seconds. */
  expires_in: number;
  refresh_token: string;
  device_id: string;
  user_id: string;
  tenant_id: string;
}

export interface SignIn {
  tenantId: string;
  userId: string;
  device: DeviceInput;
  /** How the user proved who they are, for the security trail and the wording of the new-device alert. */
  method: 'magic_link' | 'email_code' | 'passkey';
}

/** A sign-in that registered a device, for the new-device alert after the commit (§4.2). */
export interface NewDevice {
  tenantId: string;
  userId: string;
  deviceId: string;
  platform: DeviceInput['platform'];
  method: SignIn['method'];
  /** The user's other signed-in `full` devices, which get the alert. */
  others: string[];
}

/** A device on the devices screen (F0.4). */
export interface DeviceView {
  id: string;
  platform: DeviceInput['platform'];
  form_factor: DeviceInput['form_factor'];
  app_version: string | null;
  /** `full`: a signed-in app; `capture`: a watch or share credential. */
  scope: 'full' | 'capture';
  capture_kind: 'watch' | 'share' | null;
  last_seen_at: Date | null;
  created_at: Date;
  /** Until then this device cannot export or delete the account (D-109); null once it has passed. */
  restricted_until: Date | null;
  /** The device that asks. */
  is_current: boolean;
  /** False for a `full` device without a live session: it may still hold local data. */
  signed_in: boolean;
}

export interface SignedIn {
  tokens: SessionTokens;
  newDevice?: NewDevice | undefined;
}

const sessions = schema.auth_sessions;
const devices = schema.devices;

type Refresh =
  | { kind: 'issued'; tokens: SessionTokens }
  | { kind: 'reused'; alert: Awaited<ReturnType<OwnerAlerts['prepare']>> }
  | { kind: 'revoked'; wipe: boolean }
  | { kind: 'expired' };

export class SessionService {
  constructor(
    private readonly db: AuthDatabase,
    private readonly keys: TokenKeys,
    private readonly clock: () => Date,
    private readonly hasher: Hasher,
    private readonly alerts: OwnerAlerts,
    private readonly pushes: SecurityPushes = noPushes,
    private readonly log?: Logger,
  ) {}

  /**
   * Signs a user in on a device. Runs in the transaction of the proof, so a failed sign-in leaves no session. Pass a
   * `newDevice` of the result to `alertNewDevice` once that transaction has committed.
   */
  async start(
    tx: Transaction,
    { tenantId, userId, device, method }: SignIn,
    requester: Requester,
  ): Promise<SignedIn> {
    const now = this.clock();
    const {
      id: deviceId,
      created,
      alert,
    } = await this.registerDevice(tx, userId, tenantId, device, now);
    const refreshToken = await this.insertSession(
      tx,
      { tenantId, userId, deviceId },
      requester,
      now,
    );
    await recordEvent(tx, tenantId, now, {
      kind: 'auth.sign_in',
      outcome: 'success',
      userId,
      deviceId,
      ipHash: this.hasher.ip(requester.ip),
      userAgent: requester.userAgent,
      detail: { method, new_device: created },
    });
    const tokens = await this.tokens(
      { sub: userId, tenant_id: tenantId, device_id: deviceId },
      refreshToken,
      now,
    );
    if (!alert) return { tokens };
    const others = await otherFullDevices(tx, { sub: userId, device_id: deviceId }, now);
    return {
      tokens,
      newDevice: { tenantId, userId, deviceId, platform: device.platform, method, others },
    };
  }

  /**
   * The mailbox-takeover tripwire (§4.2): a new device signed in by email alone, while other `full` devices are signed
   * in, pushes "not you? revoke" to each of them with a one-tap revoke. A device signed in with a passkey gets the same
   * push as a notice: `method` tells the app to word it without urgency. Every new device writes
   * `auth.new_device_sign_in`, which says whether an alert went out. The owner's first device alerts nobody.
   * Runs after the sign-in has committed, so it never fails it: a failure is logged.
   */
  async alertNewDevice(newDevice: NewDevice | undefined, requester: Requester): Promise<void> {
    if (!newDevice) return;
    const { tenantId, userId, deviceId, platform, method, others } = newDevice;
    const now = this.clock();
    try {
      const sent =
        others.length > 0 &&
        (await this.pushes.send(
          { tenantId, userId, deviceIds: others },
          {
            kind: 'new_device_sign_in',
            platform,
            method,
            revokeToken: this.revokeToken(newDevice, now),
          },
        ));
      await this.db.withTenant({ tenantId }, (tx) =>
        recordEvent(tx, tenantId, now, {
          kind: 'auth.new_device_sign_in',
          outcome: 'success',
          userId,
          deviceId,
          ipHash: this.hasher.ip(requester.ip),
          userAgent: requester.userAgent,
          detail: { method, platform, alerted_devices: others.length, alert_sent: sent },
        }),
      );
    } catch (error) {
      this.log?.error('New-device alert not recorded', { error });
    }
  }

  /**
   * The one tap of the alert: ends the new device's sessions and disables it, without a step-up (§4.2). It is the
   * owner's revoke of a device they do not know, so its next request answers `wipe: true`. Unknown, forged or expired
   * tokens are `401 E_UNAUTHENTICATED`; a second tap changes nothing.
   */
  async revokeByAlert(token: string, requester: Requester): Promise<void> {
    const now = this.clock();
    const match = /^([\da-f-]{36})\.([\da-f-]{36})\.(\d{1,12})\.([\w-]{43})$/.exec(token);
    const [, tenantId = '', deviceId = '', expiry = '0', signature = ''] = match ?? [];
    const valid =
      match !== null &&
      Number(expiry) * 1000 > now.getTime() &&
      sameHash(
        Buffer.from(signature, 'base64url'),
        this.hasher.revoke(tenantId, deviceId, Number(expiry)),
      );
    if (!valid) throw new ApiError('E_UNAUTHENTICATED');
    await this.db.withTenant({ tenantId }, (tx) =>
      this.disable(tx, { tenantId, deviceId, requester, now, via: 'new_device_alert' }),
    );
  }

  /**
   * The devices screen (F0.4, T0.4-09): the user's `full` devices that were ever signed in, and their capture credentials
   * that still work, most recently seen first. A device that is signed out (its refresh token expired, was reused or
   * logged out) is listed with `signed_in: false` for `SIGNED_OUT_LIST_DAYS` after it was last seen: it may still hold
   * the local database, and a stolen phone kept offline past the refresh lifetime must stay revocable. Revoked devices
   * are not listed: they hold no access.
   */
  async devices(claims: TokenClaims): Promise<DeviceView[]> {
    const now = this.clock();
    const oldest = new Date(now.getTime() - SIGNED_OUT_LIST_DAYS * DAY);
    return this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      const live = tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.device_id, devices.id),
            isNull(sessions.revoked_at),
            gt(sessions.expires_at, now),
          ),
        );
      const any = tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.device_id, devices.id));
      const rows = await tx
        .select({
          id: devices.id,
          platform: devices.platform,
          form_factor: devices.form_factor,
          app_version: devices.app_version,
          scope: devices.scope,
          capture_kind: devices.capture_kind,
          last_seen_at: devices.last_seen_at,
          created_at: devices.created_at,
          restricted_until: devices.restricted_until,
          signed_in: sql<boolean>`${devices.scope} = 'capture' OR ${exists(live)}`,
        })
        .from(devices)
        .where(
          and(
            eq(devices.user_id, claims.sub),
            isNull(devices.disabled_at),
            or(
              and(
                eq(devices.scope, 'full'),
                or(
                  exists(live),
                  and(
                    exists(any),
                    gt(sql`coalesce(${devices.last_seen_at}, ${devices.created_at})`, oldest),
                  ),
                ),
              ),
              and(eq(devices.scope, 'capture'), gt(devices.credential_expires_at, now)),
            ),
          ),
        )
        .orderBy(sql`${devices.last_seen_at} DESC NULLS LAST`, devices.id);
      return rows.map((row) => ({
        ...row,
        // The query lists no probe credential.
        scope: row.scope === 'capture' ? ('capture' as const) : ('full' as const),
        restricted_until:
          row.restricted_until && row.restricted_until > now ? row.restricted_until : null,
        is_current: row.id === claims.device_id,
      }));
    });
  }

  /**
   * The owner's revoke from the devices screen (F0.4, AC 6): ends the device's sessions, disables it and its push, so
   * its next request answers `E_SESSION_REVOKED` with `wipe: true` and `/v1/sync/token` refuses it. This device signs
   * out instead (`400 E_INVALID_REQUEST`, fields `["id"]`): a revoke would wipe the screen that asked. A device of
   * another user, or none, is `404 E_NOT_FOUND`; a second revoke changes nothing.
   */
  async revokeByOwner(claims: TokenClaims, deviceId: string, requester: Requester): Promise<void> {
    if (deviceId === claims.device_id) throw new ApiError('E_INVALID_REQUEST', { fields: ['id'] });
    const now = this.clock();
    await this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      const [device] = await tx
        .select({ disabledAt: devices.disabled_at })
        .from(devices)
        .where(
          and(
            eq(devices.id, deviceId),
            eq(devices.user_id, claims.sub),
            ne(devices.scope, 'probe'),
          ),
        );
      if (!device) throw new ApiError('E_NOT_FOUND');
      if (device.disabledAt) return;
      await this.disable(tx, {
        tenantId: claims.tenant_id,
        deviceId,
        requester,
        now,
        via: 'devices_screen',
        by: claims.device_id,
      });
    });
  }

  /**
   * Disables a device for good: its sessions end, its push and capture credential stop, and `disabled_at` makes its next
   * request answer `wipe: true`. A device already disabled is left as it is.
   */
  private async disable(
    tx: Transaction,
    {
      tenantId,
      deviceId,
      requester,
      now,
      via,
      by,
    }: {
      tenantId: string;
      deviceId: string;
      requester: Requester;
      now: Date;
      via: 'new_device_alert' | 'devices_screen';
      /** The device that revoked it. */
      by?: string;
    },
  ): Promise<void> {
    // The sessions first, then the device: the order of a refresh (`rotate`), so the two never wait for each other.
    await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.device_id, deviceId))
      .for('update');
    const [device] = await tx
      .update(devices)
      .set({
        disabled_at: now,
        push_provider: 'none',
        push_token: null,
        webpush_subscription: null,
        credential_hash: null,
        credential_prev_hash: null,
      })
      .where(and(eq(devices.id, deviceId), isNull(devices.disabled_at)))
      .returning({ userId: devices.user_id, scope: devices.scope });
    if (!device) return;
    await this.revokeDevice(tx, deviceId, now);
    await recordEvent(tx, tenantId, now, {
      kind: device.scope === 'capture' ? 'device.capture_credential_revoked' : 'device.revoked',
      outcome: 'success',
      userId: device.userId,
      deviceId,
      ipHash: this.hasher.ip(requester.ip),
      userAgent: requester.userAgent,
      detail: { via, ...(by ? { by_device_id: by } : {}) },
    });
  }

  private revokeToken({ tenantId, deviceId }: NewDevice, now: Date): string {
    const expiry = Math.floor(now.getTime() / 1000) + REVOKE_DAYS * 86_400;
    const signature = this.hasher.revoke(tenantId, deviceId, expiry).toString('base64url');
    return `${tenantId}.${deviceId}.${expiry}.${signature}`;
  }

  /**
   * Exchanges a refresh token for new tokens. Throws `E_UNAUTHENTICATED` for an unknown or expired token and
   * `E_SESSION_REVOKED` for one that was revoked or reused; `wipe` is true only when the owner revoked the device.
   */
  async refresh(token: string, requester: Requester): Promise<SessionTokens> {
    const found = await this.resolve(token);
    if (!found) throw new ApiError('E_UNAUTHENTICATED');
    const outcome = await this.db.withTenant({ tenantId: found.tenantId }, (tx) =>
      this.rotate(tx, found, requester),
    );
    switch (outcome.kind) {
      case 'issued':
        return outcome.tokens;
      case 'reused':
        await this.alerts.send(outcome.alert);
        throw new ApiError('E_SESSION_REVOKED', { wipe: false });
      case 'revoked':
        throw new ApiError('E_SESSION_REVOKED', { wipe: outcome.wipe });
      case 'expired':
        throw new ApiError('E_UNAUTHENTICATED');
    }
  }

  /** Ends every session of the token's device. An unknown or already ended token is not an error. */
  async logout(token: string, requester: Requester): Promise<void> {
    const found = await this.resolve(token);
    if (!found) return;
    await this.db.withTenant({ tenantId: found.tenantId }, async (tx) => {
      const now = this.clock();
      const [row] = await tx
        .select({ userId: sessions.user_id, deviceId: sessions.device_id })
        .from(sessions)
        .where(eq(sessions.id, found.id));
      if (!row) return;
      const ended = await this.revokeDevice(tx, row.deviceId, now);
      if (ended === 0) return;
      await recordEvent(tx, found.tenantId, now, {
        kind: 'auth.logout',
        outcome: 'success',
        userId: row.userId,
        deviceId: row.deviceId,
        ipHash: this.hasher.ip(requester.ip),
        userAgent: requester.userAgent,
      });
    });
  }

  /**
   * For every authenticated request: the token is valid, and its device still has a live session. A revoked device
   * learns it at its next request, not when its access token expires (AC 2, AC 6).
   */
  async authenticate(token: string): Promise<TokenClaims> {
    const now = this.clock();
    let claims: TokenClaims;
    try {
      claims = await this.keys.verify(token, 'api', now);
    } catch {
      throw new ApiError('E_UNAUTHENTICATED');
    }
    const state = await this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      const [device] = await tx
        .select({ disabledAt: devices.disabled_at, userId: devices.user_id })
        .from(devices)
        .where(eq(devices.id, claims.device_id));
      if (!device || device.userId !== claims.sub) return 'unknown' as const;
      if (device.disabledAt) return 'wipe' as const;
      const [live] = await tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.device_id, claims.device_id),
            isNull(sessions.revoked_at),
            gt(sessions.expires_at, now),
          ),
        )
        .limit(1);
      return live ? ('live' as const) : ('revoked' as const);
    });
    if (state === 'unknown') throw new ApiError('E_UNAUTHENTICATED');
    if (state !== 'live') throw new ApiError('E_SESSION_REVOKED', { wipe: state === 'wipe' });
    return claims;
  }

  /** The tenant and row of a refresh token, through the only lookup that works before the tenant is known. */
  private async resolve(token: string): Promise<{ tenantId: string; id: string } | undefined> {
    const hash = hashSecret(token);
    const { rows } = await this.db.withLookup('', (tx) =>
      tx.execute<{ tenant_id: string; id: string }>(
        sql`SELECT tenant_id, id FROM resolve_refresh(${hash})`,
      ),
    );
    const [row] = rows;
    return row && { tenantId: row.tenant_id, id: row.id };
  }

  private async rotate(
    tx: Transaction,
    { tenantId, id }: { tenantId: string; id: string },
    requester: Requester,
  ): Promise<Refresh> {
    const now = this.clock();
    const [first] = await tx
      .select({ deviceId: sessions.device_id })
      .from(sessions)
      .where(eq(sessions.id, id));
    if (!first) return { kind: 'expired' };
    // Locks the device's sessions, so two refreshes of one device run one after the other.
    await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.device_id, first.deviceId))
      .for('update');
    // Read again once the lock is held. A locking SELECT picks its rows when it starts, so a refresh that waited for
    // the lock would not see the session the other one just made, take the rotated token for a revoked one, and answer
    // 401 inside the grace. A new statement sees what was committed while it waited.
    const family = await tx.select().from(sessions).where(eq(sessions.device_id, first.deviceId));
    const row = family.find((session) => session.id === id);
    if (!row) return { kind: 'expired' };
    const [device] = await tx
      .select({ disabledAt: devices.disabled_at })
      .from(devices)
      .where(eq(devices.id, row.device_id));
    if (!device || device.disabledAt) return { kind: 'revoked', wipe: true };

    const claims = { sub: row.user_id, tenant_id: tenantId, device_id: row.device_id };
    const issue = async (): Promise<Refresh> => {
      const refreshToken = await this.insertSession(
        tx,
        { tenantId, userId: row.user_id, deviceId: row.device_id },
        requester,
        now,
      );
      await tx.update(devices).set({ last_seen_at: now }).where(eq(devices.id, row.device_id));
      return { kind: 'issued', tokens: await this.tokens(claims, refreshToken, now) };
    };

    if (row.revoked_at === null) {
      if (row.expires_at <= now) return { kind: 'expired' };
      // The new token replaces every live one of the device; a sibling made during the grace ends here too.
      await tx
        .update(sessions)
        .set({ revoked_at: now })
        .where(and(eq(sessions.device_id, row.device_id), isNull(sessions.revoked_at)));
      return issue();
    }

    // A rotated token has a successor that was created at the moment it was revoked; a logout or a revocation has none.
    const revokedAt = row.revoked_at.getTime();
    const rotated = family.some(
      (session) => session.id !== row.id && session.created_at.getTime() === revokedAt,
    );
    if (!rotated) return { kind: 'revoked', wipe: false };
    if (now.getTime() - revokedAt <= GRACE_SECONDS * 1000) {
      // The response to the first refresh may be lost: the second one gets tokens too, and the next use of either
      // ends the other.
      return issue();
    }

    // Reuse: the token may have been copied. The device signs in again but keeps its data (wipe: false, AC 2, AC 11).
    await this.revokeDevice(tx, row.device_id, now);
    await recordEvent(tx, tenantId, now, {
      kind: 'auth.refresh_reuse_revoked',
      outcome: 'blocked',
      userId: row.user_id,
      deviceId: row.device_id,
      ipHash: this.hasher.ip(requester.ip),
      userAgent: requester.userAgent,
      detail: { seconds_since_rotation: Math.round((now.getTime() - revokedAt) / 1000) },
    });
    return { kind: 'reused', alert: await this.alerts.prepare(tx, row.user_id, 'refresh_reuse') };
  }

  /** Returns how many sessions ended. `devices.disabled_at` stays unset: only the owner's revoke sets it. */
  private async revokeDevice(tx: Transaction, deviceId: string, now: Date): Promise<number> {
    const ended = await tx
      .update(sessions)
      .set({ revoked_at: now })
      .where(and(eq(sessions.device_id, deviceId), isNull(sessions.revoked_at)))
      .returning({ id: sessions.id });
    return ended.length;
  }

  private async insertSession(
    tx: Transaction,
    { tenantId, userId, deviceId }: { tenantId: string; userId: string; deviceId: string },
    { ip, userAgent }: Requester,
    now: Date,
  ): Promise<string> {
    const refreshToken = newSecret();
    await tx.insert(sessions).values({
      id: newId(),
      tenant_id: tenantId,
      user_id: userId,
      device_id: deviceId,
      refresh_token_hash: hashSecret(refreshToken),
      expires_at: new Date(now.getTime() + REFRESH_DAYS * DAY),
      last_seen_at: now,
      ip_hash: this.hasher.ip(ip),
      user_agent: userAgent?.slice(0, 200) ?? null,
      // The successor of a rotated token is recognised by this moment (see `rotate`).
      created_at: now,
    });
    return refreshToken;
  }

  /**
   * Updates the device the client names, if it is this user's and not revoked; otherwise registers a new one. A device
   * id is not a secret, so a sign-in never inherits the device's step-up proof, and a known device without a live
   * session alerts the other devices like a new one (`alert`).
   */
  private async registerDevice(
    tx: Transaction,
    userId: string,
    tenantId: string,
    { id, platform, form_factor, app_version, locale }: DeviceInput,
    now: Date,
  ): Promise<{ id: string; created: boolean; alert: boolean }> {
    const values = {
      platform,
      form_factor,
      app_version: app_version ?? null,
      locale,
      last_seen_at: now,
    };
    if (id) {
      const [live] = await tx
        .select({ id: schema.auth_sessions.id })
        .from(schema.auth_sessions)
        .where(
          and(
            eq(schema.auth_sessions.device_id, id),
            isNull(schema.auth_sessions.revoked_at),
            gt(schema.auth_sessions.expires_at, now),
          ),
        )
        .limit(1);
      const [known] = await tx
        .update(devices)
        .set({ ...values, step_up_at: null, step_up_level: null })
        .where(
          and(
            eq(devices.id, id),
            eq(devices.user_id, userId),
            eq(devices.scope, 'full'),
            isNull(devices.disabled_at),
          ),
        )
        .returning({ id: devices.id });
      if (known) return { id: known.id, created: false, alert: !live };
    }
    // The server chooses the id: an id chosen by the client could collide with a row of another tenant.
    const deviceId = newId();
    await tx
      .insert(devices)
      .values({ id: deviceId, tenant_id: tenantId, user_id: userId, ...values });
    return { id: deviceId, created: true, alert: true };
  }

  private async tokens(
    claims: TokenClaims,
    refreshToken: string,
    now: Date,
  ): Promise<SessionTokens> {
    return {
      access_token: await this.keys.sign('api', claims, now),
      expires_in: TOKEN_SECONDS,
      refresh_token: refreshToken,
      device_id: claims.device_id,
      user_id: claims.sub,
      tenant_id: claims.tenant_id,
    };
  }
}

/** The user's other `full` devices with a live session: the ones that hear of a change and could approve one. */
export async function otherFullDevices(
  tx: Transaction,
  { sub, device_id }: Pick<TokenClaims, 'sub' | 'device_id'>,
  now: Date,
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ id: schema.devices.id })
    .from(schema.devices)
    .innerJoin(schema.auth_sessions, eq(schema.auth_sessions.device_id, schema.devices.id))
    .where(
      and(
        eq(schema.devices.user_id, sub),
        eq(schema.devices.scope, 'full'),
        ne(schema.devices.id, device_id),
        isNull(schema.devices.disabled_at),
        isNull(schema.auth_sessions.revoked_at),
        gt(schema.auth_sessions.expires_at, now),
      ),
    )
    .orderBy(sql`${schema.devices.id}`);
  return rows.map(({ id }) => id);
}
