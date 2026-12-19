// SPDX-License-Identifier: AGPL-3.0-only
import { COMMAND_ERRORS } from './commands/errors.js';

/**
 * Every code that a client can receive, from a command or as `code` in an RFC 9457 answer of the API. A new code needs
 * a message in the catalogs `errors` of packages/i18n; without it the type check fails.
 */
export const ERROR_CODES = [
  ...COMMAND_ERRORS,
  'E_DEPENDENCY_REJECTED',
  'E_INVALID_REQUEST',
  'E_UNAUTHENTICATED',
  'E_SESSION_REVOKED',
  'E_STEP_UP_REQUIRED',
  'E_DEVICE_RESTRICTED',
  'E_FORBIDDEN',
  'E_TENANT_MISMATCH',
  'E_TOO_LARGE',
  'E_CLIENT_TOO_OLD',
  'E_RATE_LIMITED',
  'E_INTERNAL',
  'E_UNAVAILABLE',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
