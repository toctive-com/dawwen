// SPDX-License-Identifier: AGPL-3.0-only
// Step-up re-authentication (02-architecture §4.2, F0.4, T0.4-17): a security-sensitive change needs a proof of presence
// on this device from the last 5 minutes. Level 1 accepts an email code on web and desktop; Level 2 never does, because
// the mailbox is the same factor as the magic-link sign-in and receives the notice too.
import type { devicePlatformSchema, StepUpRule } from '@dawwen/core';
import { type AuthDatabase, schema, type Transaction } from '@dawwen/db';
import { renderEmail } from '@dawwen/notify';
import type { Logger } from '@dawwen/observability';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { ApiError, type StepUpNeed } from '../problem/api-error.js';
import { type OwnerAlerts, writerFor } from './alerts.js';
import { recordEvent } from './audit.js';
import type { TokenClaims } from './keys.js';
import { SlidingWindowLimiter } from './limiter.js';
import type { SecurityPushes } from './push.js';
import { type Hasher, hashSecret, newCode, newId, newSecret, sameHash } from './secrets.js';
import { otherFullDevices, type Requester } from './sessions.js';

/** A proof counts this long (§4.2). */
export const FRESH_MINUTES = 5;
/** An emailed step-up code lives as long as a sign-in code, and 5 wrong tries use it up. */
export const CODE_MINUTES = 15;
export const CODE_ATTEMPTS = 5;

export type StepUpLevel = 1 | 2;
export type StepUpMethod = StepUpNeed['methods'][number];
type Platform = z.infer<typeof devicePlatformSchema>;

const MINUTE = 60_000;
const devices = schema.devices;
const verifications = schema.auth_verifications;

/** Web and desktop have no device-bound key yet, so their Level 1 is the email code (§4.2). */
const EMAIL_CODE_PLATFORMS: readonly Platform[] = ['web', 'macos', 'windows', 'linux'];
const DESKTOP_PLATFORMS: readonly Platform[] = ['macos', 'windows', 'linux'];

export class StepUpService {
  private readonly verifyPerDevice = new SlidingWindowLimiter({ max: 10, windowSeconds: 60 });
  private readonly requestPerDevice = new SlidingWindowLimiter({ max: 5, windowSeconds: 3600 });

  constructor(
    private readonly db: AuthDatabase,
    private readonly clock: () => Date,
    private readonly hasher: Hasher,
    private readonly alerts: OwnerAlerts,
    private readonly pushes: SecurityPushes,
    private readonly log?: Logger,
  ) {}

  /**
   * Throws `403 E_STEP_UP_REQUIRED`, with the level and the methods this device has, unless the device proved presence
   * at that level in the last 5 minutes.
   */
  async require(claims: TokenClaims, rule: StepUpRule): Promise<StepUpLevel> {
    const now = this.clock();
    const { level, proof, platform, passkey } = await this.db.withTenant(
      { tenantId: claims.tenant_id },
      async (tx) => {
        const [device] = await tx
          .select({
            at: devices.step_up_at,
            level: devices.step_up_level,
            platform: devices.platform,
          })
          .from(devices)
          .where(eq(devices.id, claims.device_id));
        const hasPasskey = await this.hasPasskey(tx, claims);
        return {
          level: await this.levelOf(tx, claims, rule, hasPasskey),
          proof: device,
          platform: device?.platform,
          passkey: hasPasskey,
        };
      },
    );
    const fresh =
      proof?.at &&
      proof.level !== null &&
      now.getTime() - proof.at.getTime() <= FRESH_MINUTES * MINUTE;
    if (fresh && (proof.level ?? 0) >= level) return level;
    throw new ApiError('E_STEP_UP_REQUIRED', {
      stepUp: { level, methods: platform ? methodsFor(platform, level, passkey) : [] },
    });
  }

  /** Emails a code that proves Level 1 on this web or desktop device. */
  async requestEmailCode(claims: TokenClaims): Promise<void> {
    const now = this.clock();
    this.limit(this.requestPerDevice, claims.device_id, now);
    const mail = await this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      await this.assertEmailCodeDevice(tx, claims);
      const reader = await writerFor(tx, claims.sub);
      if (!reader) throw new ApiError('E_UNAUTHENTICATED');
      // One active code per user: a new request ends the previous one.
      await tx
        .update(verifications)
        .set({ consumed_at: now })
        .where(and(this.ofUser(reader.email), isNull(verifications.consumed_at)));
      const code = newCode();
      const tokenHash = hashSecret(newSecret());
      await tx.insert(verifications).values({
        id: newId(),
        tenant_id: claims.tenant_id,
        user_id: claims.sub,
        email: reader.email,
        purpose: 'step_up',
        token_hash: tokenHash,
        code_hash: this.hasher.code(tokenHash, code),
        // Typed only on the device that asked for it.
        request_nonce_hash: hashSecret(claims.device_id),
        expires_at: new Date(now.getTime() + CODE_MINUTES * MINUTE),
        created_at: now,
      });
      const { t } = reader.writer;
      return {
        to: reader.email,
        ...renderEmail(reader.writer, {
          subject: t('auth.step_up_subject'),
          paragraphs: [
            t('auth.step_up_code', { code }),
            t('auth.step_up_how'),
            t('auth.step_up_ignore'),
          ],
        }),
      };
    });
    await this.alerts.send(mail);
  }

  /** Checks the emailed code. Right: the device has Level 1 for 5 minutes. Wrong: `400` naming `code`. */
  async verifyEmailCode(
    claims: TokenClaims,
    code: string,
    requester: Requester,
  ): Promise<{ level: StepUpLevel; expires_at: Date }> {
    const now = this.clock();
    this.limit(this.verifyPerDevice, claims.device_id, now);
    const right = await this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      await this.assertEmailCodeDevice(tx, claims);
      const reader = await writerFor(tx, claims.sub);
      const [row] = reader
        ? await tx
            .select()
            .from(verifications)
            .where(
              and(
                this.ofUser(reader.email),
                eq(verifications.user_id, claims.sub),
                isNull(verifications.consumed_at),
                gt(verifications.expires_at, now),
              ),
            )
            .for('update')
        : [];
      const ok =
        row !== undefined &&
        sameHash(row.request_nonce_hash, hashSecret(claims.device_id)) &&
        sameHash(row.code_hash, this.hasher.code(row.token_hash, code));
      if (row && ok) {
        await tx
          .update(verifications)
          .set({ consumed_at: now })
          .where(eq(verifications.id, row.id));
        await this.recordProof(tx, claims, 1, 'email_code', requester);
        return true;
      }
      if (row) {
        const attempts = row.attempts + 1;
        await tx
          .update(verifications)
          .set({ attempts, ...(attempts >= CODE_ATTEMPTS && { consumed_at: now }) })
          .where(eq(verifications.id, row.id));
      }
      return false;
    });
    if (!right) {
      await this.db.withTenant({ tenantId: claims.tenant_id }, (tx) =>
        recordEvent(tx, claims.tenant_id, this.clock(), {
          kind: 'auth.step_up_failed',
          outcome: 'failure',
          userId: claims.sub,
          deviceId: claims.device_id,
          ipHash: this.hasher.ip(requester.ip),
          userAgent: requester.userAgent,
          detail: { method: 'email_code' },
        }),
      );
      throw new ApiError('E_INVALID_REQUEST', { fields: ['code'] });
    }
    return { level: 1, expires_at: new Date(now.getTime() + FRESH_MINUTES * MINUTE) };
  }

  /**
   * Marks the device as proven at `level` now, and writes `auth.step_up_verified`. The passkey path (`passkeys.ts`) and
   * the push-approve (F4.3) call this too, with level 2.
   */
  async recordProof(
    tx: Transaction,
    claims: TokenClaims,
    level: StepUpLevel,
    method: StepUpMethod,
    requester: Requester,
  ): Promise<void> {
    const now = this.clock();
    await tx
      .update(devices)
      .set({ step_up_at: now, step_up_level: level })
      .where(eq(devices.id, claims.device_id));
    await recordEvent(tx, claims.tenant_id, now, {
      kind: 'auth.step_up_verified',
      outcome: 'success',
      userId: claims.sub,
      deviceId: claims.device_id,
      ipHash: this.hasher.ip(requester.ip),
      userAgent: requester.userAgent,
      detail: { method, level },
    });
  }

  /**
   * The out-of-band notice of a covered change (§4.2): an email to the account address and a push to every other `full`
   * device. Not suppressible. It runs after the change has committed, so it never fails it: a failure is logged.
   */
  async notice(claims: TokenClaims, action: string): Promise<void> {
    try {
      const { mail, others } = await this.db.withTenant(
        { tenantId: claims.tenant_id },
        async (tx) => ({
          mail: await this.alerts.prepare(tx, claims.sub, 'step_up_change'),
          others: await otherFullDevices(tx, claims, this.clock()),
        }),
      );
      await this.alerts.send(mail);
      await this.pushes.send(
        { tenantId: claims.tenant_id, userId: claims.sub, deviceIds: others },
        { kind: 'step_up_change', action },
      );
    } catch (error) {
      this.log?.error('Step-up notice not sent', { error });
    }
  }

  /**
   * `adaptive` is Level 2 once the account has a passkey or a second signed-in `full` device; `until_passkey` once it
   * has a passkey (§4.2).
   */
  private async levelOf(
    tx: Transaction,
    claims: TokenClaims,
    rule: StepUpRule,
    hasPasskey: boolean,
  ): Promise<StepUpLevel> {
    if (rule === 1 || rule === 2) return rule;
    if (hasPasskey) return 2;
    if (rule === 'until_passkey') return 1;
    return (await otherFullDevices(tx, claims, this.clock())).length > 0 ? 2 : 1;
  }

  private async hasPasskey(tx: Transaction, claims: TokenClaims): Promise<boolean> {
    const [passkey] = await tx
      .select({ id: schema.auth_passkeys.id })
      .from(schema.auth_passkeys)
      .where(eq(schema.auth_passkeys.user_id, claims.sub))
      .limit(1);
    return passkey !== undefined;
  }

  /** On iOS and Android the proof is the device-bound biometric, never a code from the mailbox. */
  private async assertEmailCodeDevice(tx: Transaction, claims: TokenClaims): Promise<void> {
    const [device] = await tx
      .select({ platform: devices.platform })
      .from(devices)
      .where(eq(devices.id, claims.device_id));
    if (!device || !EMAIL_CODE_PLATFORMS.includes(device.platform)) {
      throw new ApiError('E_FORBIDDEN');
    }
  }

  private ofUser(email: string) {
    return and(eq(verifications.email, email), eq(verifications.purpose, 'step_up'));
  }

  private limit(limiter: SlidingWindowLimiter, key: string, now: Date): void {
    const { allowed, retryAfterSeconds } = limiter.take(key, now);
    if (!allowed) throw new ApiError('E_RATE_LIMITED', { retryAfterSeconds });
  }
}

/**
 * What this server can verify for a level on a platform, most preferred first. A passkey proves either level wherever
 * the app can use one (not yet in the desktop app, whose web view is unreliable with WebAuthn, §4.2). The device-bound
 * biometric and the push-approve with a number (F4.3) join the list when they exist; until then Level 2 without a
 * passkey has no method.
 */
export function methodsFor(
  platform: Platform,
  level: StepUpLevel,
  hasPasskey: boolean,
): StepUpMethod[] {
  return [
    ...(hasPasskey && !DESKTOP_PLATFORMS.includes(platform) ? ['passkey' as const] : []),
    ...(level === 1 && EMAIL_CODE_PLATFORMS.includes(platform) ? ['email_code' as const] : []),
  ];
}
