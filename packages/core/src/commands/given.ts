// SPDX-License-Identifier: AGPL-3.0-only
// The rows of `given` runs (COMMAND_RUNS in `contract.ts`) that belong to a user.
import type { Session } from './define.js';
import type { Row } from './repo.js';

/**
 * The value of a `given` row's column that is the user of the session, such as `notifications.user_id`: a recorded run
 * cannot name the user of the device that replays it. `givenRow` puts the user in its place.
 */
export const SESSION_USER = '<session user>';

/** The row of a `given` run for the session's user. */
export const givenRow = <T extends Row>(row: T, session: Session): T =>
  Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      value === SESSION_USER ? session.userId : value,
    ]),
  ) as T;
