// SPDX-License-Identifier: AGPL-3.0-only
import type { ErrorCode } from '@dawwen/core';

/** A refusal that the client can act on. Throw it anywhere in a request; other errors become `E_INTERNAL`. */
export class ApiError extends Error {
  override name = 'ApiError';

  /** `fields` are names from the code, such as `patch.locale`, never values. */
  constructor(
    readonly code: ErrorCode,
    readonly options: {
      fields?: readonly string[];
      retryAfterSeconds?: number;
      /** Only with `E_SESSION_REVOKED`: the app deletes its local data only when this is true. */
      wipe?: boolean;
    } = {},
  ) {
    super(code);
  }
}
