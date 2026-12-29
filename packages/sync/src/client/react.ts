// SPDX-License-Identifier: AGPL-3.0-only
// What screens use: `useQuery` to read, `useSyncClient().write(command)` to write, `useSyncStatus()` to show sync, and
// `useActiveScope()` for what the views show.
import type { ActiveScope } from '@dawwen/core';
import { PowerSyncContext, useQuery } from '@powersync/react';
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useSyncExternalStore,
} from 'react';
import type { SyncClient } from './client.js';
import { ACTIVE_SCOPE_QUERY, type ActiveScopeRow, scopeOf } from './scope.js';
import { IDLE_SYNC_STATE, type SyncState } from './status.js';

const SyncContext = createContext<SyncClient | undefined>(undefined);

/**
 * Above the screens. Without a client, such as while signed out, `useSyncClient()` is `undefined`; the screens below stay
 * mounted when one arrives.
 */
export function SyncProvider({
  client,
  children,
}: {
  client: SyncClient | undefined;
  children?: ReactNode;
}) {
  return createElement(
    SyncContext.Provider,
    { value: client },
    createElement(PowerSyncContext.Provider, { value: client?.db ?? null }, children),
  );
}

/** `undefined` above a `SyncProvider`, such as on the sign-in page. */
export function useSyncClient(): SyncClient | undefined {
  return useContext(SyncContext);
}

export function useSyncStatus(): SyncState {
  const client = useSyncClient();
  return useSyncExternalStore(
    (listener) => client?.status$.subscribe(listener) ?? (() => undefined),
    () => client?.status$.get() ?? IDLE_SYNC_STATE,
  );
}

export interface ActiveScopeState {
  /** The portfolio while loading, signed out, or when the chosen workspace is archived or gone. */
  scope: ActiveScope;
  isLoading: boolean;
  /** Stores the scope on this device. Signed out there is no database: it throws. */
  setScope: (scope: ActiveScope) => Promise<void>;
}

/**
 * The scope of this device (F4.1 Behavior 4), live: it changes with a switch on this device, and falls back to the
 * portfolio when another device archives the workspace. Views pass it to `scopeFilter()`.
 */
export function useActiveScope(): ActiveScopeState {
  const client = useSyncClient();
  const { data, isLoading } = useQuery<ActiveScopeRow>(ACTIVE_SCOPE_QUERY);
  const setScope = useCallback(
    async (scope: ActiveScope) => {
      if (!client) throw new Error('No sync client: the user is signed out');
      await client.setDeviceValue('active_scope', scope);
    },
    [client],
  );
  return { scope: scopeOf(data[0]), isLoading: Boolean(client) && isLoading, setScope };
}

/** Rows that change with the database. Decode them with `decodeRow()` before a command reads them. */
export { useQuery };
