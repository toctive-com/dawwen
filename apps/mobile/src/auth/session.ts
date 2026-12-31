// SPDX-License-Identifier: AGPL-3.0-only
// The sign-in state of this device (F0.4, 02-architecture §4.2). It never decides to delete local data: a refresh that
// fails, a reused refresh token (`wipe: false`) or a missing network only ask for a new sign-in or wait. Only the
// server's `wipe: true` reaches `onWipe` (T0.4-09).
import { RequestError } from '@dawwen/api-client';
import type { Locale } from '@dawwen/i18n';
import type {
  DeviceInput,
  PasskeyAssertion,
  PasskeyRequestOptions,
  Passkeys,
  SessionTokens,
  StoredSession,
  TokenStore,
} from './types';

/** Why the sign-in screen shows: the user signed out, or the server ended the session. */
export type SignedOutReason =
  /** The refresh token expired or is unknown. Local data stays. */
  | 'expired'
  /** A reused refresh token ended the sessions of this device (`wipe: false`). Local data stays. */
  | 'revoked'
  /** The owner removed this device (`wipe: true`). */
  | 'removed';

export type SessionState =
  | { status: 'loading' }
  | { status: 'signed_out'; reason?: SignedOutReason }
  | {
      status: 'signed_in';
      userId: string;
      tenantId: string;
      deviceId: string;
      /** The last refresh got no answer. Local data stays usable; uploads and sync wait. */
      isOffline: boolean;
    };

/** The calls of the sign-in routes; `api.ts` makes them with the generated client. */
export interface AuthApi {
  requestLink: (email: string) => Promise<{ nonce?: string | undefined }>;
  verify: (input: {
    token?: string;
    email?: string;
    code?: string;
    nonce?: string | undefined;
    device: DeviceInput;
  }) => Promise<SessionTokens>;
  /** A challenge for signing in with any passkey of the site. */
  passkeyOptions: () => Promise<PasskeyRequestOptions>;
  passkeySignIn: (input: {
    credential: PasskeyAssertion;
    device: DeviceInput;
  }) => Promise<SessionTokens>;
  refresh: (refreshToken: string | undefined) => Promise<SessionTokens>;
  logout: (refreshToken: string | undefined) => Promise<void>;
}

export interface SessionOptions {
  api: AuthApi;
  store: TokenStore;
  /** What a sign-in says about this device, in the language of the moment. */
  device: (locale: Locale) => DeviceInput;
  /** Milliseconds of a clock that only goes forward. Only measures how long a token has lived, never its expiry date. */
  now?: () => number;
  /** Lets one refresh run at a time across tabs of a browser. */
  exclusive?: (<T>(work: () => Promise<T>) => Promise<T>) | undefined;
  /**
   * The owner removed this device (or signed out everywhere, or deleted the account): delete the local data of who was
   * signed in (T0.4-09, `erase-local.ts`). The session ends after it, also when it fails.
   */
  onWipe?:
    ((who: { userId: string; tenantId: string; deviceId: string }) => Promise<void>) | undefined;
}

/** A token that expires within this time is refreshed first, for clocks that differ and slow networks. */
const MARGIN_MS = 60_000;

interface Access {
  token: string;
  expiresAt: number;
}

/** Statuses of an answer that say nothing about the session: wait and try again later. */
const isPassing = (error: RequestError) =>
  error.details.status === undefined ||
  error.details.status >= 500 ||
  error.code === 'E_RATE_LIMITED' ||
  error.code === 'E_UNAVAILABLE';

export class SessionManager {
  private state: SessionState = { status: 'loading' };
  private readonly listeners = new Set<(state: SessionState) => void>();
  private access: Access | undefined;
  private refreshing: Promise<string> | undefined;
  /** Several requests can be refused at once: the first ends the session, the others wait for it. */
  private ending: Promise<void> | undefined;
  /** The session that ends deletes the local data: nobody may wait for it (see `end`). */
  private isWiping = false;
  /** The email and nonce of the last request, only in memory (F0.4: "native apps keep the nonce in memory"). */
  private pending: { email: string; nonce?: string | undefined } | undefined;
  private readonly now: () => number;

  constructor(private readonly options: SessionOptions) {
    this.now = options.now ?? (() => performance.now());
  }

  get current(): SessionState {
    return this.state;
  }

  /** The email of the last request, for the code step. */
  get pendingEmail(): string | undefined {
    return this.pending?.email;
  }

  subscribe(listener: (state: SessionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Reads the stored session. A device that has one is signed in at once, also offline; the refresh runs behind it
   * (AC 1: no sign-in screen after 10 days offline).
   */
  async start(): Promise<void> {
    const stored = await this.options.store.readSession().catch(() => undefined);
    if (!stored) {
      this.set({ status: 'signed_out' });
      return;
    }
    this.set({ status: 'signed_in', ...idsOf(stored), isOffline: false });
    await this.accessToken().catch(() => undefined);
  }

  /** Emails a link and a code. The answer is the same for every address, so it says nothing about the account. */
  async requestLink(email: string): Promise<void> {
    const { nonce } = await this.options.api.requestLink(email);
    this.pending = { email, nonce };
  }

  /** Forgets the request, to ask with another email. */
  forgetRequest(): void {
    this.pending = undefined;
  }

  /** The code works only on the device that asked, with the nonce of its request. */
  async verifyCode(code: string, locale: Locale): Promise<void> {
    const pending = this.pending;
    if (!pending) throw new RequestError('E_UNAUTHENTICATED');
    await this.signIn({ email: pending.email, code, nonce: pending.nonce }, locale);
  }

  /** After the tap on the landing page, never on opening it (AC 12). On the device that asked, with its nonce. */
  async verifyLink(token: string, locale: Locale): Promise<void> {
    await this.signIn({ token, nonce: this.pending?.nonce }, locale);
  }

  /**
   * Signs in with a passkey of this site: no email, the passkey names its account. The browser asks for the fingerprint,
   * face or screen lock; a cancel rejects with its `NotAllowedError`.
   */
  async signInWithPasskey(locale: Locale, passkeys: Passkeys): Promise<void> {
    const credential = await passkeys.get(await this.options.api.passkeyOptions());
    const tokens = await this.options.api.passkeySignIn({
      credential,
      device: await this.deviceInput(locale),
    });
    this.pending = undefined;
    await this.keep(tokens);
  }

  /**
   * A valid access token, refreshed when needed. Throws a `RequestError`: `E_UNAVAILABLE` offline, or the code of the
   * refusal after the state has changed.
   */
  async accessToken(): Promise<string> {
    // A session that is ending gives no token, also while its local data is being deleted.
    if (this.state.status !== 'signed_in' || this.ending)
      throw new RequestError('E_UNAUTHENTICATED');
    if (this.access && this.access.expiresAt - MARGIN_MS > this.now()) return this.access.token;
    // Two refreshes with one token would look like a stolen copy after 30 s, so there is only ever one.
    this.refreshing ??= this.refresh().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  /** For any route that answered: a revoked session there means the same as in a refresh. */
  async handleError(error: unknown): Promise<void> {
    if (!(error instanceof RequestError)) return;
    if (error.code === 'E_SESSION_REVOKED')
      await this.end(error.details.wipe ? 'removed' : 'revoked', error);
    else if (error.code === 'E_UNAUTHENTICATED') this.access = undefined;
  }

  /** Settles once a session that is ending has ended, its local data deleted if the server said so. */
  settled(): Promise<void> {
    return this.ending ?? Promise.resolve();
  }

  /** Ends the session here and on the server. Offline, it still ends here. */
  async signOut(): Promise<void> {
    const stored = await this.options.store.readSession().catch(() => undefined);
    await this.options.api.logout(stored?.refreshToken).catch(() => undefined);
    await this.clear();
    this.set({ status: 'signed_out' });
  }

  private async signIn(
    input: { token?: string; email?: string; code?: string; nonce?: string | undefined },
    locale: Locale,
  ) {
    const tokens = await this.options.api.verify({
      ...input,
      device: await this.deviceInput(locale),
    });
    this.pending = undefined;
    await this.keep(tokens);
  }

  /** This device, with the id of its earlier sign-in so the server keeps its row. */
  private async deviceInput(locale: Locale): Promise<DeviceInput> {
    const deviceId = await this.options.store.readDeviceId().catch(() => undefined);
    return { ...this.options.device(locale), ...(deviceId ? { id: deviceId } : {}) };
  }

  private async refresh(): Promise<string> {
    const work = async () => {
      // Another tab may have refreshed while this one waited.
      const stored = await this.options.store.readSession();
      if (!stored) throw new RequestError('E_UNAUTHENTICATED');
      return this.options.api.refresh(stored.refreshToken);
    };
    try {
      const tokens = await (this.options.exclusive ? this.options.exclusive(work) : work());
      await this.keep(tokens);
      return tokens.access_token;
    } catch (error) {
      const refused =
        error instanceof RequestError ? error : new RequestError('E_INTERNAL', { cause: error });
      if (isPassing(refused)) {
        if (this.state.status === 'signed_in' && !this.state.isOffline) {
          this.set({ ...this.state, isOffline: true });
        }
      } else if (refused.code === 'E_SESSION_REVOKED') {
        await this.end(refused.details.wipe ? 'removed' : 'revoked', refused);
      } else {
        // E_UNAUTHENTICATED or E_FORBIDDEN: the token is gone, unknown or not allowed here. Sign in again.
        await this.end('expired', refused);
      }
      throw refused;
    }
  }

  /** Stores the refresh token before anything uses the new access token, so an app killed now loses nothing. */
  private async keep(tokens: SessionTokens): Promise<void> {
    const stored: StoredSession = {
      userId: tokens.user_id,
      tenantId: tokens.tenant_id,
      deviceId: tokens.device_id,
      ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
    };
    await this.options.store.writeSession(stored);
    this.access = { token: tokens.access_token, expiresAt: this.now() + tokens.expires_in * 1000 };
    this.set({ status: 'signed_in', ...idsOf(stored), isOffline: false });
  }

  /**
   * Ends the session; the first refusal does, the others join it. A wipe is not waited for: the erasers close the sync
   * stream, and the stream may itself be waiting for the request that brought the refusal (its token or an upload), so
   * neither would ever end. Meanwhile `accessToken` refuses, which lets the stream stop; `settled` waits for the end.
   */
  private end(reason: SignedOutReason, error: RequestError): Promise<void> {
    if (this.state.status === 'signed_in' && !this.ending) {
      this.access = undefined;
      // `wipe` comes only from the server's answer (AC 11): nothing here sets it.
      this.isWiping = reason === 'removed' && error.details.wipe === true;
      this.ending = this.finish(this.state, reason).finally(() => {
        this.ending = undefined;
        this.isWiping = false;
      });
    }
    return this.isWiping ? Promise.resolve() : this.settled();
  }

  private async finish(
    { userId, tenantId, deviceId }: Extract<SessionState, { status: 'signed_in' }>,
    reason: SignedOutReason,
  ): Promise<void> {
    try {
      if (this.isWiping) await this.options.onWipe?.({ userId, tenantId, deviceId });
    } catch {
      // The session ends all the same: a device that the owner removed must not stay signed in.
    } finally {
      await this.clear();
      this.set({ status: 'signed_out', reason });
    }
  }

  /** Forgets the tokens, never the device id or local data. */
  private async clear(): Promise<void> {
    this.access = undefined;
    await this.options.store.clearSession().catch(() => undefined);
  }

  private set(state: SessionState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}

const idsOf = ({ userId, tenantId, deviceId }: StoredSession) => ({ userId, tenantId, deviceId });
