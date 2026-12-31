// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Time math for the two things that run out on their own: push watches (Google channels, Graph subscriptions) and the
 * refresh token of a Google app in testing mode. Numbers and sources are in docs/spikes/calendar-providers.md (T4.6-01).
 * Pure: the caller passes `now`, and stores what the provider granted, not what it asked for.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type WatchProvider = 'google' | 'microsoft';

/**
 * The lifetime to ask for. Google: the documented default `params.ttl` of a Calendar events channel is 604 800 s; no
 * maximum is documented, so we ask for the default and trust the granted `expiration`. Graph: 10 080 minutes is the
 * maximum for Outlook events without resource data; we ask one minute less so clock skew cannot push the request over.
 */
export const WATCH_LIFETIME_MS: Readonly<Record<WatchProvider, number>> = {
  google: 7 * DAY,
  microsoft: 10_080 * MINUTE - MINUTE,
};

/** Renew this long before the granted expiry, but never earlier than half-way through the watch's life. */
export const RENEWAL_LEAD_MS = DAY;

/** The expiry to request for a new watch created at `now`. */
export function requestedWatchExpiry(provider: WatchProvider, now: Date): Date {
  return new Date(now.getTime() + WATCH_LIFETIME_MS[provider]);
}

export interface WatchLease {
  /** When the watch was created (our clock). */
  readonly createdAt: Date;
  /** The expiry the provider granted (Google `expiration`, Graph `expirationDateTime`); it may be shorter than asked. */
  readonly expiresAt: Date;
}

/**
 * When the renewal job should act. A watch that the provider granted for less than two days is renewed at half its
 * life, so a shortened grant still renews in time; a full week is renewed a day before it ends, leaving the renewal
 * job (and its retries) a day of margin.
 */
export function watchRenewalAt(lease: WatchLease): Date {
  const created = lease.createdAt.getTime();
  const expires = lease.expiresAt.getTime();
  const lifetime = Math.max(0, expires - created);
  const lead = Math.min(RENEWAL_LEAD_MS, lifetime / 2);
  return new Date(expires - lead);
}

export type WatchState = 'healthy' | 'renew' | 'expired';

/**
 * `renew`: create a new watch and stop the old one after the new one is confirmed (Google has no renew call; Graph is
 * renewed by `PATCH expirationDateTime`). `expired`: the watch lapsed, so changes may have been missed; create a new
 * watch and run an incremental sync at once. An expired watch does not invalidate the sync cursor; only the provider's
 * answer to the sync request does (see `classifySyncFailure`).
 */
export function watchState(lease: WatchLease, now: Date): WatchState {
  const t = now.getTime();
  if (t >= lease.expiresAt.getTime()) return 'expired';
  if (t >= watchRenewalAt(lease).getTime()) return 'renew';
  return 'healthy';
}

/**
 * A Google Cloud app whose consent screen is external and in "Testing" gets refresh tokens that expire 7 days after
 * they are issued (D-068 keeps the app there until T4.6-18). A new consent issues a new token and restarts the clock.
 */
export const TESTING_MODE_REFRESH_TTL_MS = 7 * DAY;

/** F4.6 edge case: the re-consent banner shows a day before the token expires. */
export const RECONSENT_BANNER_LEAD_MS = DAY;

export interface ConsentWindow {
  readonly expiresAt: Date;
  readonly bannerFrom: Date;
}

/**
 * The life of a testing-mode refresh token issued at `issuedAt`. Returns `null` for a published app, whose refresh
 * tokens do not expire on a timer (they still die on revocation, password change or six months without use; the
 * adapter learns that from `invalid_grant`).
 */
export function googleConsentWindow(issuedAt: Date, testingMode: boolean): ConsentWindow | null {
  if (!testingMode) return null;
  const expiresAt = issuedAt.getTime() + TESTING_MODE_REFRESH_TTL_MS;
  return {
    expiresAt: new Date(expiresAt),
    bannerFrom: new Date(expiresAt - RECONSENT_BANNER_LEAD_MS),
  };
}
