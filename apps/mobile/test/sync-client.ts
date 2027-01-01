// SPDX-License-Identifier: AGPL-3.0-only
// `@dawwen/sync/client` in Jest, which cannot load PowerSync's ES modules. packages/sync tests the real one on SQLite;
// here a fake client hands out rows and a status, so the app's own code around it runs.
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useSyncExternalStore,
} from 'react';
import { type ActiveScope, PORTFOLIO_SCOPE } from '@dawwen/core';
import { IDLE_SYNC_STATE, type SyncState } from '@dawwen/sync/status';

// What has no PowerSync in it is the real code.
export * from '@dawwen/sync/status';
export * from '@dawwen/sync/device-values';

type Row = Record<string, unknown>;

export interface FakeState {
  connected: boolean;
  /** The rows of each table, which `useQuery` hands out by the table after its `FROM`. */
  tables: Record<string, Row[]>;
  /** Whether `useQuery` still waits for its first answer: every query, or only those of the named tables. */
  loading?: boolean | readonly string[];
  /** Whether storing the scope fails, as a write to a broken database would. */
  scopeFails?: boolean;
  /** The whole status, for the screens of sync. Without it, the idle state with `connected`. */
  sync?: SyncState;
}

export interface FakeClient {
  /** Reads the rows of `local_action_log` of one command, as the real database would (src/shell/undoable.ts). */
  db: { getAll: (sql: string, params?: unknown[]) => Promise<Row[]> };
  state: FakeState;
  listeners: Set<() => void>;
  write: (command: { name: string }, args: unknown) => Promise<string>;
  /** Stores the value in the `local_kv` rows, as JSON, like the real client. */
  setDeviceValue: (key: string, value: unknown) => Promise<void>;
  newId: () => string;
  connect: () => Promise<void>;
  syncNow: () => Promise<void>;
  /** The `pending` of `sync`, read now, as the real one reads the database. */
  pendingCommands: () => Promise<number>;
  replayRejected: () => Promise<number>;
  close: () => Promise<void>;
}

/** A client whose rows and status a test changes with `set`. */
export function createFakeClient(state: Partial<FakeState> = {}) {
  const client: FakeClient = {
    db: {
      getAll: jest.fn((sql: string, params: unknown[] = []) => {
        if (!/\bFROM\s+local_action_log\b/i.test(sql)) {
          return Promise.reject(new Error(`The fake database has no answer to: ${sql}`));
        }
        const [commandId] = params;
        const rows = (client.state.tables['local_action_log'] ?? [])
          .filter((row) => row['command_id'] === commandId)
          .sort((a, b) => Number(a['seq']) - Number(b['seq']));
        return Promise.resolve(rows);
      }),
    },
    state: { connected: false, tables: {}, ...state },
    listeners: new Set(),
    write: jest.fn(() => Promise.resolve('command')),
    setDeviceValue: jest.fn((key: string, value: unknown) => {
      storeDeviceValue(client, key, value);
      return Promise.resolve();
    }),
    newId: jest.fn(() => '019b6a00-0000-7000-8000-000000000001'),
    connect: jest.fn(() => Promise.resolve()),
    syncNow: jest.fn(() => Promise.resolve()),
    pendingCommands: jest.fn(() => Promise.resolve(client.state.sync?.pending ?? 0)),
    replayRejected: jest.fn(() => Promise.resolve(0)),
    close: jest.fn(() => Promise.resolve()),
  };
  const set = (next: Partial<FakeState>) => {
    client.state = {
      ...client.state,
      ...next,
      tables: { ...client.state.tables, ...next.tables },
    };
    for (const listener of client.listeners) listener();
  };
  return { client, set };
}

const Context = createContext<FakeClient | undefined>(undefined);

export function SyncProvider({ client, children }: { client?: FakeClient; children?: ReactNode }) {
  return createElement(Context.Provider, { value: client }, children);
}

export const useSyncClient = () => useContext(Context);

function useFakeState(): FakeState | undefined {
  const client = useContext(Context);
  return useSyncExternalStore(
    (listener) => {
      client?.listeners.add(listener);
      return () => client?.listeners.delete(listener);
    },
    () => client?.state,
  );
}

const CONNECTED: SyncState = { ...IDLE_SYNC_STATE, connected: true };

export function useSyncStatus(): SyncState {
  const state = useFakeState();
  return state?.sync ?? (state?.connected ? CONNECTED : IDLE_SYNC_STATE);
}

const EMPTY: Row[] = [];

export function useQuery(sql: string) {
  const state = useFakeState();
  const table = /\bFROM\s+(\w+)/i.exec(sql)?.[1] ?? '';
  const loading = state?.loading ?? false;
  const isLoading = typeof loading === 'boolean' ? loading : loading.includes(table);
  return { data: isLoading ? EMPTY : (state?.tables[table] ?? EMPTY), isLoading };
}

/** Stores a scope in the `local_kv` rows of the fake, as `SyncClient.setDeviceValue` does in the real one. */
function storeScope(client: FakeClient, scope: ActiveScope) {
  storeDeviceValue(client, 'active_scope', scope);
}

function storeDeviceValue(client: FakeClient, key: string, value: unknown) {
  const others = (client.state.tables['local_kv'] ?? []).filter((r) => r['id'] !== key);
  const row = { id: key, value: JSON.stringify(value) };
  client.state = {
    ...client.state,
    tables: { ...client.state.tables, local_kv: [...others, row] },
  };
  for (const listener of client.listeners) listener();
}

/** The scope stored in the `local_kv` rows of the fake, as JSON like the real one; the portfolio without one. */
export function useActiveScope() {
  const client = useContext(Context);
  const state = useFakeState();
  const row = state?.tables['local_kv']?.find((r) => r['id'] === 'active_scope');
  let scope: ActiveScope = PORTFOLIO_SCOPE;
  try {
    const value = row?.['value'];
    const stored = JSON.parse(typeof value === 'string' ? value : 'null') as ActiveScope | null;
    if (stored?.kind === 'workspace') scope = stored;
  } catch {
    // The portfolio, as the real hook does with bad JSON.
  }
  const setScope = (next: ActiveScope) => {
    if (!client) return Promise.reject(new Error('No sync client: the user is signed out'));
    if (client.state.scopeFails) return Promise.reject(new Error('The database refused the write'));
    storeScope(client, next);
    return Promise.resolve();
  };
  return { scope, isLoading: false, setScope };
}

export class SyncClient {
  constructor() {
    throw new Error('Jest has no PowerSync: pass `start` to AppSyncProvider');
  }
}
