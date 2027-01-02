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
export {
  agentCallGroup,
  type AgentCallGroup,
  type AgentWrites,
  countAgentWrites,
  itemLocksOf,
  lockAgentWrites,
} from './agent-calls.js';
export {
  type CommandCall,
  type CommandOrigin,
  type CommandsRun,
  runCommand,
  runCommands,
  type RunOptions,
} from './commands/run.js';
export {
  CAPTURE_PROCESS,
  type CaptureProcessJob,
  createJobSender,
  type Job,
  type JobQueue,
  NUDGE_MATERIALIZE,
  type NudgeMaterializeJob,
  PERSON_INTERACTION,
  type PersonInteractionJob,
  SENT_QUEUES,
  type SenderOptions,
} from './jobs.js';
export {
  type AliasOptions,
  learnAlias,
  type LearnedAlias,
  NEW_ROW,
  trustedAlias,
  writeAliases,
} from './commands/aliases.js';
export {
  confirmationTenants,
  entityRefsOfGroup,
  expireDueToolCalls,
  expireOverlappingToolCalls,
  IllegalToolCallMove,
  lockToolCall,
  moveToolCall,
  type NewToolCall,
  recordToolCall,
  type ToolCallPatch,
  type ToolCallRow,
} from './agent-tool-calls.js';
export { createRepo, withNameNorm } from './commands/repo.js';
export {
  INTERACTION_SOURCES,
  latestInteraction,
  runPersonInteraction,
  sendPersonInteraction,
  touchLastInteraction,
  type TouchResult,
} from './interactions.js';
export { NATURAL_KEYS, NaturalKeyMatch } from './commands/natural-keys.js';
export {
  checkExportCoverage,
  type ColumnTypes,
  databaseColumns,
  type ExportEntries,
  exportCells,
} from './export/coverage.js';
export { serverOwnedColumns } from './commands/server-owned.js';
export { lintDatabase } from './lint/lint.js';
export { listen, type ListenOptions } from './listen.js';
export { migrate } from './migrate.js';
export { type ExportMapping, type TableEntry, TABLES } from './registry.js';
export {
  type DeviceDecoding,
  type SqliteType,
  type SyncedTable,
  syncedTables,
} from './replication.js';
export * as schema from './schema/index.js';
export { Keyring, type Sealed, SecretError } from './secrets/keyring.js';
export {
  addSecret,
  deleteSecret,
  listSecrets,
  type NewSecret,
  readSecret,
  replaceSecret,
  rotateMasterKey,
  type Rotation,
  type SecretInfo,
} from './secrets/store.js';
export {
  type ItemText,
  itemSearchVector,
  lexeme,
  refreshItemSearch,
  searchQuery,
  searchVector,
  wordAlternatives,
} from './search.js';
export {
  noteSearchSwept,
  type SearchBacklog,
  searchBacklog,
  type SearchSweepOptions,
  type SearchSweepResult,
  sweepSearchDirty,
} from './search-sweep.js';
export {
  countPersonMemory,
  erasePersonMemory,
  type PersonErasureScope,
  type PersonMemoryCounts,
} from './erasure.js';
export { advanceRun, type DueRun, dueRunTenants, takeDueRuns } from './scheduled-runs.js';
export { seed } from './seed.js';
export { type SweepOptions, sweepWindows } from './sweep.js';
export { readView, viewQuerySql } from './views.js';
export { assertSyntheticTenants, countsIn, spendTenants, SyntheticTenantError } from './tenants.js';
