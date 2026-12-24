// SPDX-License-Identifier: AGPL-3.0-only
// Passkeys (F0.4, 02-architecture §4.2, T0.4-05): WebAuthn registration, sign-in and step-up with the RP id of D-014.
// `@simplewebauthn/server` checks the ceremonies; this module keeps the credentials, the single-use challenges and the
// security trail. A passkey proves Level 2, because it is a device-bound factor that the mailbox cannot replace.
import { randomBytes } from 'node:crypto';
import { type passkeyCeremonySchema, SYSTEM_TENANT_ID } from '@dawwen/core';
import { type AuthDatabase, schema, type Transaction } from '@dawwen/db';
import type { Logger } from '@dawwen/observability';
import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { and, asc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { ApiError } from '../problem/api-error.js';
import { recordEvent } from './audit.js';
import type { TokenClaims } from './keys.js';
import { SlidingWindowLimiter } from './limiter.js';
import { type Hasher, hashSecret, newId } from './secrets.js';
import type { DeviceInput, Requester, SessionService, SessionTokens } from './sessions.js';
import { FRESH_MINUTES, type StepUpService } from './step-up.js';

/** A challenge is answered within this time, once. The browser gives up after `TIMEOUT_MS`. */
export const CHALLENGE_MINUTES = 5;
const TIMEOUT_MS = 180_000;
const MINUTE = 60_000;
const RP_NAME = 'Dawwen';
/** EdDSA, ES256 and RS256: what platform authenticators and security keys make. */
const ALGORITHMS = [-8, -7, -257];

/** The relying party (D-014): `dawwen.toctive.com` in production, `localhost` in development and the browser tests. */
export interface PasskeyParty {
  rpId: string;
  /** The web app's origin, the only one whose ceremonies count. */
  origin: string;
}

/** What the owner sees of a passkey. Never the key or the credential id. */
export interface PasskeyView {
  id: string;
  name: string | null;
  created_at: Date;
  last_used_at: Date | null;
}

type Ceremony = z.infer<typeof passkeyCeremonySchema>;

const passkeys = schema.auth_passkeys;
const challenges = schema.auth_challenges;

export class PasskeyService {
  private readonly signInPerIp = new SlidingWindowLimiter({ max: 20, windowSeconds: 60 });
  private readonly perDevice = new SlidingWindowLimiter({ max: 20, windowSeconds: 3600 });

  constructor(
    private readonly db: AuthDatabase,
    private readonly sessions: SessionService,
    private readonly stepUp: StepUpService,
    private readonly hasher: Hasher,
    private readonly clock: () => Date,
    private readonly party: PasskeyParty,
    private readonly log?: Logger,
  ) {}

  /**
   * Starts adding a passkey to the signed-in user. Needs the step-up of the covered action "adding a passkey" (§4.2):
   * Level 1 for the first passkey, Level 2 once one exists. It is checked here as well as on `register`, so the app asks
   * for the proof before the browser asks for a fingerprint.
   */
  async registrationOptions(claims: TokenClaims): Promise<PublicKeyCredentialCreationOptionsJSON> {
    this.limit(this.perDevice, `register:${claims.device_id}`);
    await this.stepUp.require(claims, 'until_passkey');
    return this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      const [user] = await tx
        .select({ email: schema.users.email, name: schema.users.display_name })
        .from(schema.users)
        .where(and(eq(schema.users.id, claims.sub), eq(schema.users.status, 'active')));
      if (!user) throw new ApiError('E_UNAUTHENTICATED');
      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID: this.party.rpId,
        userName: user.email,
        userDisplayName: user.name,
        // The user id, so a discoverable passkey names its user (checked at sign-in). Not the email: it changes.
        userID: Buffer.from(claims.sub.replaceAll('-', ''), 'hex'),
        challenge: randomBytes(32),
        timeout: TIMEOUT_MS,
        attestationType: 'none',
        // Discoverable, so sign-in needs no email; with user verification, so it is a second factor in itself.
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        excludeCredentials: (await this.credentialsOf(tx, claims.sub)).map(descriptorOf),
        supportedAlgorithmIDs: ALGORITHMS,
      });
      await this.issue(tx, claims.tenant_id, 'register', options.challenge, claims);
      return options;
    });
  }

  /** Verifies the new credential against its challenge and keeps it. The route also needs the step-up (`@StepUp`). */
  async register(
    claims: TokenClaims,
    credential: RegistrationResponseJSON,
    name: string | undefined,
    requester: Requester,
  ): Promise<PasskeyView> {
    const challenge = challengeOf(credential.response.clientDataJSON);
    // Used up before it is checked, in its own transaction: a failed attempt cannot be tried again.
    if (!(await this.consume(claims.tenant_id, 'register', challenge, claims))) {
      throw new ApiError('E_INVALID_REQUEST', { fields: ['credential'] });
    }
    const verified = await verifyRegistrationResponse({
      response: credential,
      expectedChallenge: challenge,
      expectedOrigin: this.party.origin,
      expectedRPID: this.party.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    }).catch(() => {
      // The library's message can quote what was sent, so only the fact is logged.
      this.log?.info('Passkey registration refused', { stage: 'register' });
      return undefined;
    });
    if (!verified?.verified) throw new ApiError('E_INVALID_REQUEST', { fields: ['credential'] });
    const {
      credential: made,
      credentialBackedUp,
      credentialDeviceType,
    } = verified.registrationInfo;
    const now = this.clock();
    const credentialId = Buffer.from(made.id, 'base64url');
    // A credential id is unique across tenants. Taken already: the browser sent a credential that exists.
    const [taken] = await this.db.withLookup(credentialId.toString('hex'), (tx) =>
      tx.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.credential_id, credentialId)),
    );
    if (taken) throw new ApiError('E_INVALID_REQUEST', { fields: ['credential'] });
    return this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      const id = newId();
      await tx.insert(passkeys).values({
        id,
        tenant_id: claims.tenant_id,
        user_id: claims.sub,
        credential_id: credentialId,
        public_key: Buffer.from(made.publicKey),
        counter: made.counter,
        transports: made.transports ?? null,
        name: name ?? null,
        created_at: now,
      });
      await recordEvent(tx, claims.tenant_id, now, {
        kind: 'auth.passkey_registered',
        outcome: 'success',
        userId: claims.sub,
        deviceId: claims.device_id,
        ipHash: this.hasher.ip(requester.ip),
        userAgent: requester.userAgent,
        detail: {
          passkey_id: id,
          device_type: credentialDeviceType,
          backed_up: credentialBackedUp,
        },
      });
      return { id, name: name ?? null, created_at: now, last_used_at: null };
    });
  }

  /** A challenge for signing in with any passkey of this RP: the passkey names its user. */
  async signInOptions(requester: Requester): Promise<PublicKeyCredentialRequestOptionsJSON> {
    this.limit(this.signInPerIp, `options:${requester.ip}`);
    const options = await generateAuthenticationOptions({
      rpID: this.party.rpId,
      challenge: randomBytes(32),
      timeout: TIMEOUT_MS,
      userVerification: 'required',
    });
    // Before the tenant is known, the challenge belongs to the system tenant (§2.2), like a magic link of several tenants.
    await this.db.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
      this.issue(tx, SYSTEM_TENANT_ID, 'sign_in', options.challenge),
    );
    return options;
  }

  /**
   * Signs the device in with a passkey assertion, like a magic link: a device row, a session and `auth.sign_in` with
   * method `passkey`. Every refusal is `401 E_UNAUTHENTICATED`, without saying why.
   */
  async signIn(
    credential: AuthenticationResponseJSON,
    device: DeviceInput,
    requester: Requester,
  ): Promise<SessionTokens> {
    this.limit(this.signInPerIp, `verify:${requester.ip}`);
    const challenge = challengeOf(credential.response.clientDataJSON, 'E_UNAUTHENTICATED');
    const fresh = await this.consume(SYSTEM_TENANT_ID, 'sign_in', challenge);
    const found = await this.find(credential.rawId);
    if (!found) throw new ApiError('E_UNAUTHENTICATED');
    const passkey = fresh && (await this.check(found, credential, challenge, 'sign_in'));
    if (!passkey) {
      await this.failed(found, requester, 'auth.sign_in_failed', fresh ? 'assertion' : 'challenge');
      throw new ApiError('E_UNAUTHENTICATED');
    }
    const { tokens, newDevice } = await this.db.withTenant(
      { tenantId: found.tenantId },
      async (tx) => {
        if (!(await this.use(tx, passkey))) return { tokens: undefined, newDevice: undefined };
        return this.sessions.start(
          tx,
          { tenantId: found.tenantId, userId: found.userId, device, method: 'passkey' },
          requester,
        );
      },
    );
    if (!tokens) {
      await this.failed(found, requester, 'auth.sign_in_failed', 'counter');
      throw new ApiError('E_UNAUTHENTICATED');
    }
    await this.sessions.alertNewDevice(newDevice, requester);
    return tokens;
  }

  /** A challenge for a step-up with one of the user's passkeys. `403 E_FORBIDDEN` when the user has none. */
  async stepUpOptions(claims: TokenClaims): Promise<PublicKeyCredentialRequestOptionsJSON> {
    this.limit(this.perDevice, `step-up:${claims.device_id}`);
    return this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      const allowed = await this.credentialsOf(tx, claims.sub);
      if (allowed.length === 0) throw new ApiError('E_FORBIDDEN');
      const options = await generateAuthenticationOptions({
        rpID: this.party.rpId,
        challenge: randomBytes(32),
        timeout: TIMEOUT_MS,
        userVerification: 'required',
        allowCredentials: allowed.map(descriptorOf),
      });
      await this.issue(tx, claims.tenant_id, 'step_up', options.challenge, claims);
      return options;
    });
  }

  /**
   * A passkey assertion of the user, on the device that asked: the device may make Level 2 changes for 5 minutes
   * (§4.2, AC 13). Refused: `400 E_INVALID_REQUEST` naming `credential`, and `auth.step_up_failed`.
   */
  async proveStepUp(
    claims: TokenClaims,
    credential: AuthenticationResponseJSON,
    requester: Requester,
  ): Promise<{ level: 2; expires_at: Date }> {
    this.limit(this.perDevice, `step-up-verify:${claims.device_id}`);
    const challenge = challengeOf(credential.response.clientDataJSON);
    const fresh = await this.consume(claims.tenant_id, 'step_up', challenge, claims);
    const found = await this.find(credential.rawId);
    // Only the user's own passkey, never one of another user of the tenant.
    const own =
      found?.tenantId === claims.tenant_id && found.userId === claims.sub ? found : undefined;
    const passkey = fresh && own && (await this.check(own, credential, challenge, 'step_up'));
    const proven =
      passkey &&
      (await this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
        if (!(await this.use(tx, passkey))) return false;
        await this.stepUp.recordProof(tx, claims, 2, 'passkey', requester);
        return true;
      }));
    if (!proven) {
      await this.db.withTenant({ tenantId: claims.tenant_id }, (tx) =>
        recordEvent(tx, claims.tenant_id, this.clock(), {
          kind: 'auth.step_up_failed',
          outcome: 'failure',
          userId: claims.sub,
          deviceId: claims.device_id,
          ipHash: this.hasher.ip(requester.ip),
          userAgent: requester.userAgent,
          detail: { method: 'passkey' },
        }),
      );
      throw new ApiError('E_INVALID_REQUEST', { fields: ['credential'] });
    }
    return { level: 2, expires_at: new Date(this.clock().getTime() + FRESH_MINUTES * MINUTE) };
  }

  /** The user's passkeys, oldest first. */
  async list(claims: TokenClaims): Promise<PasskeyView[]> {
    return this.db.withTenant({ tenantId: claims.tenant_id }, (tx) =>
      tx
        .select({
          id: passkeys.id,
          name: passkeys.name,
          created_at: passkeys.created_at,
          last_used_at: passkeys.last_used_at,
        })
        .from(passkeys)
        .where(eq(passkeys.user_id, claims.sub))
        .orderBy(asc(passkeys.created_at), asc(passkeys.id)),
    );
  }

  /** Removes one of the user's passkeys. Another user's or an unknown id: `404 E_NOT_FOUND`. */
  async remove(claims: TokenClaims, id: string, requester: Requester): Promise<void> {
    await this.db.withTenant({ tenantId: claims.tenant_id }, async (tx) => {
      const [removed] = await tx
        .delete(passkeys)
        .where(and(eq(passkeys.id, id), eq(passkeys.user_id, claims.sub)))
        .returning({ id: passkeys.id });
      if (!removed) throw new ApiError('E_NOT_FOUND');
      await recordEvent(tx, claims.tenant_id, this.clock(), {
        kind: 'auth.passkey_removed',
        outcome: 'success',
        userId: claims.sub,
        deviceId: claims.device_id,
        ipHash: this.hasher.ip(requester.ip),
        userAgent: requester.userAgent,
        detail: { passkey_id: id },
      });
    });
  }

  private async issue(
    tx: Transaction,
    tenantId: string,
    ceremony: Ceremony,
    challenge: string,
    claims?: TokenClaims,
  ): Promise<void> {
    const now = this.clock();
    await tx.insert(challenges).values({
      id: newId(),
      tenant_id: tenantId,
      user_id: claims?.sub ?? null,
      device_id: claims?.device_id ?? null,
      ceremony,
      challenge_hash: hashSecret(challenge),
      expires_at: new Date(now.getTime() + CHALLENGE_MINUTES * MINUTE),
      created_at: now,
    });
  }

  /**
   * Uses up a challenge of this ceremony that is not expired, issued to this user and device (or to nobody, for
   * sign-in). Its own transaction, which commits whatever the check of the answer says next.
   */
  private async consume(
    tenantId: string,
    ceremony: Ceremony,
    challenge: string,
    claims?: TokenClaims,
  ): Promise<boolean> {
    const now = this.clock();
    const owner = claims
      ? and(eq(challenges.user_id, claims.sub), eq(challenges.device_id, claims.device_id))
      : isNull(challenges.user_id);
    const used = await this.db.withTenant({ tenantId }, (tx) =>
      tx
        .update(challenges)
        .set({ consumed_at: now })
        .where(
          and(
            eq(challenges.challenge_hash, hashSecret(challenge)),
            eq(challenges.ceremony, ceremony),
            isNull(challenges.consumed_at),
            gt(challenges.expires_at, now),
            owner,
          ),
        )
        .returning({ id: challenges.id }),
    );
    return used.length === 1;
  }

  /** The passkey of a credential id, in any tenant: the one lookup before the tenant is known (§2.1.1). */
  private async find(
    rawId: string,
  ): Promise<{ tenantId: string; userId: string; id: string } | undefined> {
    const credentialId = Buffer.from(rawId, 'base64url');
    if (credentialId.length === 0) return undefined;
    const [found] = await this.db.withLookup(credentialId.toString('hex'), (tx) =>
      tx
        .select({ tenantId: passkeys.tenant_id, userId: passkeys.user_id, id: passkeys.id })
        .from(passkeys)
        .where(eq(passkeys.credential_id, credentialId)),
    );
    return found;
  }

  /** Verifies an assertion with the stored key. The new counter is kept by `use`, which also refuses a replay. */
  private async check(
    found: { tenantId: string; userId: string; id: string },
    credential: AuthenticationResponseJSON,
    challenge: string,
    ceremony: Ceremony,
  ): Promise<{ id: string; counter: number } | undefined> {
    const [row] = await this.db.withTenant({ tenantId: found.tenantId }, (tx) =>
      tx
        .select({
          id: passkeys.id,
          credentialId: passkeys.credential_id,
          publicKey: passkeys.public_key,
          counter: passkeys.counter,
          transports: passkeys.transports,
          status: schema.users.status,
        })
        .from(passkeys)
        .innerJoin(schema.users, eq(schema.users.id, passkeys.user_id))
        .where(eq(passkeys.id, found.id)),
    );
    if (!row || row.status !== 'active') return undefined;
    // A discoverable passkey says whose it is; it must be the user the credential belongs to.
    const handle = credential.response.userHandle;
    if (handle !== undefined && handle !== userHandleOf(found.userId)) return undefined;
    try {
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response: credential,
        expectedChallenge: challenge,
        expectedOrigin: this.party.origin,
        expectedRPID: this.party.rpId,
        requireUserVerification: true,
        credential: {
          id: row.credentialId.toString('base64url'),
          publicKey: new Uint8Array(row.publicKey),
          counter: row.counter,
          transports: row.transports ?? [],
        },
      });
      return verified ? { id: row.id, counter: authenticationInfo.newCounter } : undefined;
    } catch {
      this.log?.info('Passkey assertion refused', { stage: ceremony });
      return undefined;
    }
  }

  /**
   * Keeps the new counter. An authenticator that counts must count up: an assertion with a counter that is not higher
   * than the stored one is a replay or a cloned key, and is refused. One that never counts stays at 0.
   */
  private async use(tx: Transaction, { id, counter }: { id: string; counter: number }) {
    const [used] = await tx
      .update(passkeys)
      .set({ counter, last_used_at: this.clock() })
      .where(
        and(
          eq(passkeys.id, id),
          or(
            sql`${passkeys.counter} < ${counter}`,
            and(eq(passkeys.counter, 0), sql`${counter} = 0`),
          ),
        ),
      )
      .returning({ id: passkeys.id });
    return used !== undefined;
  }

  private async credentialsOf(tx: Transaction, userId: string) {
    return tx
      .select({ id: passkeys.credential_id, transports: passkeys.transports })
      .from(passkeys)
      .where(eq(passkeys.user_id, userId))
      .orderBy(asc(passkeys.created_at));
  }

  /** A refused passkey, in its own transaction in the passkey's tenant, so the refusal leaves a record. */
  private async failed(
    found: { tenantId: string; userId: string; id: string },
    requester: Requester,
    kind: 'auth.sign_in_failed',
    reason: string,
  ): Promise<void> {
    await this.db.withTenant({ tenantId: found.tenantId }, (tx) =>
      recordEvent(tx, found.tenantId, this.clock(), {
        kind,
        outcome: 'failure',
        userId: found.userId,
        ipHash: this.hasher.ip(requester.ip),
        userAgent: requester.userAgent,
        detail: { method: 'passkey', passkey_id: found.id, reason },
      }),
    );
  }

  private limit(limiter: SlidingWindowLimiter, key: string): void {
    const { allowed, retryAfterSeconds } = limiter.take(key, this.clock());
    if (!allowed) throw new ApiError('E_RATE_LIMITED', { retryAfterSeconds });
  }
}

/** The base64url WebAuthn user handle of a user: the 16 bytes of the id. */
export const userHandleOf = (userId: string): string =>
  Buffer.from(userId.replaceAll('-', ''), 'hex').toString('base64url');

const descriptorOf = ({
  id,
  transports,
}: {
  id: Buffer;
  transports: string[] | null;
}): { id: string; transports?: AuthenticatorTransport[] } => ({
  id: id.toString('base64url'),
  ...(transports && { transports: transports as AuthenticatorTransport[] }),
});

/** The challenge that the browser signed, read from the client data. Unreadable: the request is malformed. */
function challengeOf(
  clientDataJSON: string,
  code: 'E_INVALID_REQUEST' | 'E_UNAUTHENTICATED' = 'E_INVALID_REQUEST',
): string {
  try {
    const { challenge } = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')) as {
      challenge?: unknown;
    };
    if (typeof challenge === 'string' && /^[\w-]{43}$/.test(challenge)) return challenge;
  } catch {
    // Falls through to the refusal.
  }
  throw new ApiError(code, code === 'E_INVALID_REQUEST' ? { fields: ['credential'] } : {});
}
