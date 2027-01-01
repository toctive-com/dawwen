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
  /** A model of the AI settings lacks a capability that its task requires (F0.9 AC 2). */
  'E_MODEL_CAPABILITY',
  /** A model of the AI settings is unknown, has ended, or its direct provider is not set up. */
  'E_MODEL_UNAVAILABLE',
  /** A model without an eval result for the task, saved without the explicit confirmation (F0.9 AC 3). */
  'E_MODEL_UNEVALUATED',
  /** The month's AI cap is reached: optional AI work such as "Try this model" waits (03-ai §8.2). */
  'E_BUDGET_CAPPED',
  'E_TOO_LARGE',
  'E_CLIENT_TOO_OLD',
  'E_RATE_LIMITED',
  'E_INTERNAL',
  'E_UNAVAILABLE',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
