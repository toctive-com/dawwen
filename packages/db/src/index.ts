// SPDX-License-Identifier: AGPL-3.0-only
// Database access. Application code reaches the tables only through a tenant scope.
export {
  type AuthDatabase,
  createAuthDatabase,
  createDatabase,
  type Database,
  DatabaseError,
  type DatabaseOptions,
  type Scope,
  type Transaction,
} from './database.js';
export { type CommandOrigin, runCommand, type RunOptions } from './commands/run.js';
export { createRepo } from './commands/repo.js';
export { lintDatabase } from './lint/lint.js';
export { migrate } from './migrate.js';
export * as schema from './schema/index.js';
export { seed } from './seed.js';
