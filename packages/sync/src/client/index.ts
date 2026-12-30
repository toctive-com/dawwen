// SPDX-License-Identifier: AGPL-3.0-only
// Client side of sync. Runs on devices, so it may not import server code or Node built-ins.
export { type Observable, SyncClient, type SyncClientOptions } from './client.js';
export { decodeRow, decodeValue, encodeValue } from './codec.js';
export {
  DEVICE_VALUES,
  type DeviceKey,
  type DeviceValue,
  parseDeviceValue,
  readDeviceValue,
  writeDeviceValue,
} from './device-values.js';
export {
  createAuthenticator,
  createUploader,
  isTooOld,
  type Settled,
  settleOutcomes,
  type SyncApi,
} from './connector.js';
export { createOutbox, createRejectedStore } from './outbox.js';
export {
  type ActiveScopeState,
  SyncProvider,
  useActiveScope,
  useQuery,
  useSyncClient,
  useSyncStatus,
} from './react.js';
export { applyRemap, resolveId } from './remap.js';
export { createDeviceRepo, type DeviceRepoOptions, type SqlExecutor } from './repo.js';
export { APP_SCHEMA } from './schema.js';
export {
  ACTIVE_SCOPE_QUERY,
  type ActiveScopeRow,
  readActiveScope,
  scopeFilter,
  scopeOf,
} from './scope.js';
export { deviceViewSql, readView } from './view-query.js';
export {
  IDLE_SYNC_STATE,
  isRejectedNoticeDue,
  syncIndicator,
  type SyncIndicator,
  type SyncState,
  waitingForUpdate,
} from './status.js';
export {
  type ColumnType,
  type Counter,
  type DeviceSetting,
  type IdRemap,
  LOCAL_TABLES,
  SYNCED_DECODING,
  SYNCED_TABLES,
  type SyncedTable,
  UPLOAD_TABLES,
} from './tables.js';
