// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Why `safeFetch` refused or failed a request. The first group means the target itself is not allowed (the caller shows
 * "العنوان ده مش مسموح"); the rest are transport failures of an allowed target.
 */
export type SafeFetchErrorCode =
  // The target is not allowed (no connection was made to it).
  | 'invalid_url'
  | 'scheme_not_allowed'
  | 'credentials_in_url'
  | 'host_not_allowed'
  | 'address_not_allowed'
  // The request or the transfer failed.
  | 'invalid_request'
  | 'dns_failed'
  | 'too_many_redirects'
  | 'connect_timeout'
  | 'read_timeout'
  | 'total_timeout'
  | 'aborted'
  | 'connection_failed'
  | 'response_too_large'
  | 'bad_response';

const BLOCKED: ReadonlySet<SafeFetchErrorCode> = new Set([
  'invalid_url',
  'scheme_not_allowed',
  'credentials_in_url',
  'host_not_allowed',
  'address_not_allowed',
]);

/**
 * A refusal or failure of `safeFetch`. The message and `host` never carry the URL's path, query or credentials, so the
 * error can be logged as it is (F4.3 Behavior 9, F4.6 Behavior 2).
 */
export class SafeFetchError extends Error {
  override readonly name = 'SafeFetchError';
  readonly code: SafeFetchErrorCode;
  /** The host of the hop that failed, when it is known. */
  readonly host: string | undefined;

  constructor(
    code: SafeFetchErrorCode,
    message: string,
    options: { host?: string; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.code = code;
    this.host = options.host;
  }

  /** True when the policy refused the target (as opposed to a transfer failure of an allowed target). */
  get blocked(): boolean {
    return BLOCKED.has(this.code);
  }
}
