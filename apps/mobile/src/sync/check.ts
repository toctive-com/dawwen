// SPDX-License-Identifier: AGPL-3.0-only
// The check of check.native.ts is for phones only: a browser keeps its database in OPFS or IndexedDB (database.ts).
import type { DatabaseCheck } from './check.native';

export type { DatabaseCheck } from './check.native';

export const checkDatabase = (): Promise<DatabaseCheck> =>
  Promise.reject(new Error('Only phones have this check'));

/** Browsers have no such request (check.native.ts). */
export const runRequestedCheck = (): void => undefined;
