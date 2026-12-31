// SPDX-License-Identifier: AGPL-3.0-only
/**
 * What the `calendar.sync` job does when an incremental request fails (T4.6-01, docs/spikes/calendar-providers.md).
 * The adapters of T4.6-04/-05/-11 map their transport error to `SyncFailureInput`; the job acts on the answer.
 */

export type CalendarProvider = 'google' | 'microsoft' | 'caldav';

export interface SyncFailureInput {
  readonly provider: CalendarProvider;
  /** HTTP status of the failed request. */
  readonly status: number;
  /**
   * Machine-readable reason, if any: Google `error.errors[].reason` (e.g. `rateLimitExceeded`), Graph `error.code`
   * (e.g. `syncStateNotFound`), the OAuth `error` of a refresh (`invalid_grant`), or for CalDAV the local name of the
   * precondition element in the `DAV:error` body (`valid-sync-token`).
   */
  readonly reason?: string;
}

/**
 * - `full_resync`: the cursor is gone. Drop it, list the server window again without a cursor and mark-and-sweep: rows
 *   not seen in the new listing are soft-deleted (never a wipe, so promoted items keep their links until the sweep).
 * - `reconsent`: the grant is gone (testing-mode expiry, revocation). Pause the account, keep every row, flag the busy
 *   window stale and show the re-consent banner (F4.6 AC 17).
 * - `retry`: transient; back off and try again with the same cursor.
 * - `fail`: anything else; record the error on the account (Settings › Calendars) and keep the cursor.
 */
export type SyncFailureAction = 'full_resync' | 'reconsent' | 'retry' | 'fail';

const GOOGLE_RATE_REASONS = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'quotaExceeded',
]);
const GRAPH_CURSOR_CODES = new Set(['syncstatenotfound', 'syncstateinvalid', 'resyncrequired']);
const CURSOR_PRECONDITIONS = new Set(['valid-sync-token']);

function isTransient(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export function classifySyncFailure(input: SyncFailureInput): SyncFailureAction {
  const { provider, status, reason } = input;

  // A refresh that the token endpoint refuses is the same for every OAuth provider.
  if (reason === 'invalid_grant') return 'reconsent';

  switch (provider) {
    case 'google': {
      // "the server will respond with a 410 GONE response code and the client should clear its storage and perform a
      // full synchronization without any syncToken" (events.list).
      if (status === 410) return 'full_resync';
      if (status === 401) return 'reconsent';
      if (status === 403 && reason !== undefined && GOOGLE_RATE_REASONS.has(reason)) return 'retry';
      return isTransient(status) ? 'retry' : 'fail';
    }
    case 'microsoft': {
      // Graph: "a 40X-series error with error codes such as syncStateNotFound", or 410 Gone for a forced resync.
      if (status === 410) return 'full_resync';
      if (
        reason !== undefined &&
        GRAPH_CURSOR_CODES.has(reason.toLowerCase()) &&
        status >= 400 &&
        status < 500
      ) {
        return 'full_resync';
      }
      if (status === 401) return 'reconsent';
      return isTransient(status) ? 'retry' : 'fail';
    }
    case 'caldav': {
      // RFC 6578 §3.2: an unknown or expired token fails the DAV:valid-sync-token precondition (403 in practice; 409 is
      // accepted too because some servers answer so).
      if (
        (status === 403 || status === 409) &&
        reason !== undefined &&
        CURSOR_PRECONDITIONS.has(reason)
      ) {
        return 'full_resync';
      }
      // CalDAV uses an app password, not OAuth: a 401 means the password was revoked, which also needs the owner.
      if (status === 401) return 'reconsent';
      return isTransient(status) ? 'retry' : 'fail';
    }
  }
}
