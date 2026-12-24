// SPDX-License-Identifier: AGPL-3.0-only
// What screens use: `useQuery` to read, `useSyncClient().write(command)` to write, `useSyncStatus()` to show sync.
import { PowerSyncContext } from '@powersync/react';
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useSyncExternalStore,
} from 'react';
import type { SyncClient, SyncState } from './client.js';

const SyncContext = createContext<SyncClient | undefined>(undefined);

/** Above the screens of a signed-in user. */
export function SyncProvider({ client, children }: { client: SyncClient; children?: ReactNode }) {
  return createElement(
    SyncContext.Provider,
    { value: client },
    createElement(PowerSyncContext.Provider, { value: client.db }, children),
  );
}

/** `undefined` above a `SyncProvider`, such as on the sign-in page. */
export function useSyncClient(): SyncClient | undefined {
  return useContext(SyncContext);
}

const NOTHING: SyncState = {
  connected: false,
  connecting: false,
  uploading: false,
  downloading: false,
  hasSynced: false,
  lastSyncedAt: undefined,
  pending: 0,
  kept: 0,
  updateRequired: false,
};

export function useSyncStatus(): SyncState {
  const client = useSyncClient();
  return useSyncExternalStore(
    (listener) => client?.status$.subscribe(listener) ?? (() => undefined),
    () => client?.status$.get() ?? NOTHING,
  );
}

/** Rows that change with the database. Decode them with `decodeRow()` before a command reads them. */
export { useQuery } from '@powersync/react';
