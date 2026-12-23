// SPDX-License-Identifier: AGPL-3.0-only
// Email sign-in (F0.4 "Magic link and code rules"): one row holds a link and its 6-digit code, valid once for 15 minutes.
import { type localeSchema, SYSTEM_TENANT_ID } from '@dawwen/core';
import { type AuthDatabase, schema, type Transaction } from '@dawwen/db';
import { createWriter, type Mail } from '@dawwen/notify';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { ApiError } from '../problem/api-error.js';
import {
  type Account,
  acceptsInvite,
  createAccount,
  DEFAULT_TIMEZONE,
  type SignupMode,
} from './accounts.js';
import { type OwnerAlerts, signInMail, writerFor } from './alerts.js';
import { recordEvent } from './audit.js';
import { SlidingWindowLimiter } from './limiter.js';
import { type Hasher, hashSecret, newCode, newId, newSecret, sameHash } from './secrets.js';
import type { DeviceInput, Requester, SessionService, SessionTokens } from './sessions.js';

export const LINK_MINUTES = 15;
/** Wrong codes that use up a row, whatever the addresses they came from. */
export const ATTEMPTS_PER_ROW = 5;
/** Failed codes per email: over the hour they are refused; over 24 hours code entry locks for 24 hours. */
export const FAILURES_PER_HOUR = 10;
export const FAILURES_PER_DAY = 20;
/** Requests per email in an hour. The last one allowed also alerts the owner. */
export const REQUESTS_PER_EMAIL = 5;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const verifications = schema.auth_verifications;
const users = schema.users;

/** What a request may add for an email without an account, when the sign-up mode lets it in. */
export interface SignupInput {
  /** From `admin:invite`, for `DAWWEN_SIGNUP_MODE=invite`. */
  invite?: string | undefined;
  /** The language of the mail. The account takes the language of the device that signs in. */
  locale?: z.infer<typeof localeSchema> | undefined;
}

export type VerifyInput = {
  device: DeviceInput;
  nonce?: string | undefined;
  tenantId?: string | undefined;
} & ({ token: string } | { email: string; code: string });

type CodeCheck = { kind: 'ok' } | { kind: 'refused'; locked: boolean };

export class MagicLinkService {
  private readonly perIp = new SlidingWindowLimiter({ max: 20, windowSeconds: 3600 });
  private readonly perEmail = new SlidingWindowLimiter({
    max: REQUESTS_PER_EMAIL,
    windowSeconds: 3600,
  });
  private readonly verifyPerIp = new SlidingWindowLimiter({ max: 10, windowSeconds: 60 });

  constructor(
    private readonly db: AuthDatabase,
    private readonly sessions: SessionService,
    private readonly alerts: OwnerAlerts,
    private readonly hasher: Hasher,
    private readonly clock: () => Date,
    /** The landing page of the link is on the web app. */
    private readonly webOrigin: string,
    private readonly signup: SignupMode = 'closed',
  ) {}

  /**
   * Sends a link and a code to a known address, or to a new one that the sign-up mode lets in. The answer is the same
   * for every other address, which gets no mail (AC 5). Returns the nonce that binds the code to this browser or device.
   */
  async request(
    email: string,
    requester: Requester,
    { invite, locale = 'ar' }: SignupInput = {},
  ): Promise<{ nonce: string }> {
    const now = this.clock();
    this.limit(this.perIp, `ip:${requester.ip}`, now);
    this.limit(this.perEmail, this.hasher.email(email), now);
    const nonce = newSecret();
    const accounts = await this.accountsOf(email);
    const [first] = accounts;
    if (!first && !this.mayJoin(email, invite, now)) return { nonce };

    const token = newSecret();
    const code = newCode();
    const tokenHash = hashSecret(token);
    const tenantId = this.rowTenant(accounts);
    const burst = await this.db.withTenant({ tenantId }, async (tx) => {
      // At most one active row per email: a new request ends the previous one.
      await tx
        .update(verifications)
        .set({ consumed_at: now })
        .where(and(this.ofEmail(email), isNull(verifications.consumed_at)));
      await tx.insert(verifications).values({
        id: newId(),
        tenant_id: tenantId,
        email,
        purpose: 'magic_link',
        token_hash: tokenHash,
        code_hash: this.hasher.code(tokenHash, code),
        request_nonce_hash: hashSecret(nonce),
        expires_at: new Date(now.getTime() + LINK_MINUTES * MINUTE),
        created_at: now,
      });
      const [recent] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(verifications)
        .where(
          and(this.ofEmail(email), gt(verifications.created_at, new Date(now.getTime() - HOUR))),
        );
      return recent?.count === REQUESTS_PER_EMAIL;
    });

    const url = `${this.webOrigin}/auth/verify#t=${token}`;
    const mail = first
      ? await this.db.withTenant({ tenantId: first.tenantId }, async (tx) => {
          const reader = await writerFor(tx, first.userId);
          return reader && signInMail(reader.writer, reader.email, code, url);
        })
      : signInMail(
          createWriter({ locale, numerals: 'latn', gender: null, timeZone: DEFAULT_TIMEZONE }),
          email,
          code,
          url,
        );
    const alerts = burst
      ? await this.raise(accounts, requester, 'rate_limit.exceeded', 'request_burst', {
          limit: 'magic_link_requests',
          count: REQUESTS_PER_EMAIL,
        })
      : [];
    await this.alerts.send(mail, ...alerts);
    return { nonce };
  }

  /** Consumes the row and signs the device in. Every refusal is `E_UNAUTHENTICATED`, without saying why. */
  async verify(input: VerifyInput, requester: Requester): Promise<SessionTokens> {
    this.limit(this.verifyPerIp, `ip:${requester.ip}`, this.clock());
    return 'token' in input ? this.verifyLink(input, requester) : this.verifyCode(input, requester);
  }

  private async verifyLink(
    { token, nonce, tenantId, device }: VerifyInput & { token: string },
    requester: Requester,
  ): Promise<SessionTokens> {
    const tokenHash = hashSecret(token);
    const [found] = await this.db.withLookup(tokenHash.toString('hex'), (tx) =>
      tx
        .select({
          id: verifications.id,
          tenantId: verifications.tenant_id,
          email: verifications.email,
        })
        .from(verifications)
        .where(
          and(eq(verifications.token_hash, tokenHash), eq(verifications.purpose, 'magic_link')),
        ),
    );
    if (!found) throw new ApiError('E_UNAUTHENTICATED');
    const accounts = await this.accountsOf(found.email);
    const account = this.choose(accounts, found.tenantId, tenantId);
    const joining = account === undefined;

    const consumed = await this.db.withTenant({ tenantId: found.tenantId }, async (tx) => {
      const now = this.clock();
      const [row] = await tx
        .select()
        .from(verifications)
        .where(eq(verifications.id, found.id))
        .for('update');
      const usable = row && row.consumed_at === null && row.expires_at > now;
      // Opened on the requesting device, the nonce must match: someone else's link cannot sign this device in.
      const bound = nonce === undefined || sameHash(row?.request_nonce_hash, hashSecret(nonce));
      if (usable && bound) {
        await tx
          .update(verifications)
          .set({ consumed_at: now })
          .where(eq(verifications.id, found.id));
        return true;
      }
      await this.fail(
        tx,
        found.tenantId,
        account,
        found.email,
        requester,
        usable ? 'nonce' : 'link',
      );
      return false;
    });
    if (!consumed) throw new ApiError('E_UNAUTHENTICATED');

    const { tokens, mail } = await this.signIn(
      account,
      found.email,
      device,
      'magic_link',
      requester,
      // Opened elsewhere it works, and the address hears of it ("was this you?"). A new account has nothing to lose.
      (tx, userId) =>
        nonce === undefined && !joining
          ? this.alerts.prepare(tx, userId, 'other_device')
          : Promise.resolve(undefined),
    );
    await this.alerts.send(mail);
    return tokens;
  }

  /**
   * Starts the session, in a new tenant when the address has no account yet. The account and its session are made in
   * one transaction, so a failed sign-in leaves no tenant behind.
   */
  private async signIn(
    account: Account | undefined,
    email: string,
    device: DeviceInput,
    method: 'magic_link' | 'email_code',
    requester: Requester,
    notice: (tx: Transaction, userId: string) => Promise<Mail | undefined> = () =>
      Promise.resolve(undefined),
  ): Promise<{ tokens: SessionTokens; mail: Mail | undefined }> {
    const tenantId = account?.tenantId ?? newId();
    const { tokens, newDevice, mail } = await this.db.withTenant({ tenantId }, async (tx) => {
      const owner =
        account ??
        (await createAccount(tx, tenantId, {
          email,
          locale: device.locale,
          timezone: DEFAULT_TIMEZONE,
        }));
      const signedIn = await this.sessions.start(tx, { ...owner, device, method }, requester);
      return { ...signedIn, mail: await notice(tx, owner.userId) };
    });
    await this.sessions.alertNewDevice(newDevice, requester);
    return { tokens, mail };
  }

  private async verifyCode(
    { email, code, nonce, tenantId, device }: VerifyInput & { email: string; code: string },
    requester: Requester,
  ): Promise<SessionTokens> {
    const accounts = await this.accountsOf(email);
    // Without an account, a code can only finish a sign-up that the request let in (it then made a row).
    if (accounts.length === 0 && this.signup === 'closed') throw new ApiError('E_UNAUTHENTICATED');
    const rowTenant = this.rowTenant(accounts);
    const account = this.choose(accounts, rowTenant, tenantId);

    const check = await this.db.withTenant({ tenantId: rowTenant }, (tx) =>
      this.checkCode(tx, { email, code, nonce, rowTenant, account }, requester),
    );
    if (check.kind === 'refused') {
      if (check.locked) {
        const alerts = await this.raise(
          accounts,
          requester,
          'auth.magic_link_verify_failed',
          'code_locked',
          {
            reason: 'code_locked',
            failures: FAILURES_PER_DAY,
          },
        );
        await this.alerts.send(...alerts);
      }
      throw new ApiError('E_UNAUTHENTICATED');
    }
    const { tokens } = await this.signIn(account, email, device, 'email_code', requester);
    return tokens;
  }

  /**
   * The code-guessing ceiling: failures are the `attempts` of the email's rows, so they survive a restart. A locked or
   * over-limit email gets the answer of a wrong code, and its row is left alone, so the link keeps working.
   */
  private async checkCode(
    tx: Transaction,
    {
      email,
      code,
      nonce,
      rowTenant,
      account,
    }: {
      email: string;
      code: string;
      nonce: string | undefined;
      rowTenant: string;
      account: Account | undefined;
    },
    requester: Requester,
  ): Promise<CodeCheck> {
    const now = this.clock();
    if ((await this.lockedFailures(tx, email, now)) >= FAILURES_PER_DAY) {
      await this.fail(tx, rowTenant, account, email, requester, 'locked', 'blocked');
      return { kind: 'refused', locked: false };
    }
    if (
      (await this.failuresSince(tx, email, new Date(now.getTime() - HOUR))) >= FAILURES_PER_HOUR
    ) {
      await this.fail(tx, rowTenant, account, email, requester, 'hourly_limit', 'blocked');
      return { kind: 'refused', locked: false };
    }
    const [row] = await tx
      .select()
      .from(verifications)
      .where(
        and(
          this.ofEmail(email),
          isNull(verifications.consumed_at),
          gt(verifications.expires_at, now),
        ),
      )
      .for('update');
    if (!row) {
      await this.fail(tx, rowTenant, account, email, requester, 'no_code');
      return { kind: 'refused', locked: false };
    }
    // A code counts only with the nonce of the request: typed elsewhere, it is a wrong code (AC 7).
    const bound = nonce !== undefined && sameHash(row.request_nonce_hash, hashSecret(nonce));
    const right = sameHash(row.code_hash, this.hasher.code(row.token_hash, code));
    if (bound && right) {
      await tx.update(verifications).set({ consumed_at: now }).where(eq(verifications.id, row.id));
      return { kind: 'ok' };
    }
    const attempts = row.attempts + 1;
    await tx
      .update(verifications)
      .set({ attempts, ...(attempts >= ATTEMPTS_PER_ROW && { consumed_at: now }) })
      .where(eq(verifications.id, row.id));
    await this.fail(tx, rowTenant, account, email, requester, bound ? 'wrong_code' : 'nonce');
    const day = await this.failuresSince(tx, email, new Date(row.created_at.getTime() - DAY));
    return { kind: 'refused', locked: day === FAILURES_PER_DAY };
  }

  /**
   * The most failures in any 24 hours that end within the last 24 hours: once 20 is reached, the lock lasts 24 hours
   * from there. A row's failures fall within the 15 minutes after its `created_at`, which is the time counted.
   */
  private async lockedFailures(tx: Transaction, email: string, now: Date): Promise<number> {
    const since = new Date(now.getTime() - 2 * DAY);
    const dayAgo = new Date(now.getTime() - DAY);
    const { rows } = await tx.execute<{ most: number | null }>(sql`
      SELECT max(total)::int AS most FROM (
        SELECT created_at, sum(attempts) OVER (
          ORDER BY created_at RANGE BETWEEN interval '24 hours' PRECEDING AND CURRENT ROW
        ) AS total
        FROM ${verifications}
        WHERE email = ${email}::citext AND purpose = 'magic_link' AND created_at > ${since}
      ) windows WHERE created_at > ${dayAgo}`);
    return rows[0]?.most ?? 0;
  }

  private async failuresSince(tx: Transaction, email: string, since: Date): Promise<number> {
    const [row] = await tx
      .select({ total: sql<number>`coalesce(sum(${verifications.attempts}), 0)::int` })
      .from(verifications)
      .where(and(this.ofEmail(email), gt(verifications.created_at, since)));
    return row?.total ?? 0;
  }

  /** A failed verification, in the transaction that counted it. The email is only kept as a keyed hash. */
  private fail(
    tx: Transaction,
    tenantId: string,
    account: Account | undefined,
    email: string,
    requester: Requester,
    reason: string,
    outcome: 'failure' | 'blocked' = 'failure',
  ): Promise<void> {
    return recordEvent(tx, tenantId, this.clock(), {
      kind: 'auth.magic_link_verify_failed',
      outcome,
      ...(account && tenantId === account.tenantId && { userId: account.userId }),
      ipHash: this.hasher.ip(requester.ip),
      userAgent: requester.userAgent,
      detail: { reason, email: this.hasher.email(email) },
    });
  }

  /** Writes the event in each account's tenant and prepares the owner's alert there. */
  private async raise(
    accounts: Account[],
    requester: Requester,
    kind: 'rate_limit.exceeded' | 'auth.magic_link_verify_failed',
    alert: 'request_burst' | 'code_locked',
    detail: Record<string, string | number>,
  ): Promise<(Mail | undefined)[]> {
    const mails: (Mail | undefined)[] = [];
    for (const account of accounts) {
      mails.push(
        await this.db.withTenant({ tenantId: account.tenantId }, async (tx) => {
          await recordEvent(tx, account.tenantId, this.clock(), {
            kind,
            outcome: 'blocked',
            userId: account.userId,
            ipHash: this.hasher.ip(requester.ip),
            userAgent: requester.userAgent,
            detail,
          });
          return this.alerts.prepare(tx, account.userId, alert);
        }),
      );
    }
    return mails;
  }

  /** The active users with this email, in every tenant (ADR-06: the same email in two tenants is two users). */
  private async accountsOf(email: string): Promise<Account[]> {
    return this.db.withLookup(email, (tx) =>
      tx
        .select({ tenantId: users.tenant_id, userId: users.id })
        .from(users)
        .where(and(eq(users.email, email), eq(users.status, 'active'))),
    );
  }

  /** One account: its tenant holds the row. Several: the system tenant does, until the user picks one (§2.2). */
  private rowTenant(accounts: Account[]): string {
    const [only] = accounts;
    return accounts.length === 1 && only ? only.tenantId : SYSTEM_TENANT_ID;
  }

  /**
   * The account to sign in. With several tenants for one email, the request names the tenant. Undefined: a sign-up,
   * which only a row of the system tenant for an address without an account can be, while the mode allows it.
   */
  private choose(
    accounts: Account[],
    rowTenant: string,
    tenantId: string | undefined,
  ): Account | undefined {
    if (accounts.length === 0 && rowTenant === SYSTEM_TENANT_ID && this.signup !== 'closed') {
      return undefined;
    }
    const wanted = rowTenant === SYSTEM_TENANT_ID ? tenantId : rowTenant;
    const account = accounts.find((candidate) => candidate.tenantId === wanted);
    if (account) return account;
    if (rowTenant === SYSTEM_TENANT_ID && accounts.length > 1) {
      throw new ApiError('E_INVALID_REQUEST', { fields: ['tenant_id'] });
    }
    throw new ApiError('E_UNAUTHENTICATED');
  }

  /** May an address without an account get a link that creates one? */
  private mayJoin(email: string, invite: string | undefined, now: Date): boolean {
    if (this.signup === 'open') return true;
    return this.signup === 'invite' && acceptsInvite(this.hasher, email, invite, now);
  }

  private ofEmail(email: string) {
    return and(eq(verifications.email, email), eq(verifications.purpose, 'magic_link'));
  }

  private limit(limiter: SlidingWindowLimiter, key: string, now: Date): void {
    const { allowed, retryAfterSeconds } = limiter.take(key, now);
    if (!allowed) throw new ApiError('E_RATE_LIMITED', { retryAfterSeconds });
  }
}
