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

export interface FakeState {
  connected: boolean;
  rows: Record<string, unknown>[];
}

export interface FakeClient {
  db: object;
  state: FakeState;
  listeners: Set<() => void>;
  write: (command: { name: string }, args: unknown) => Promise<string>;
  connect: () => Promise<void>;
  replayRejected: () => Promise<number>;
  close: () => Promise<void>;
}

/** A client whose rows and status a test changes with `set`. */
export function createFakeClient(state: Partial<FakeState> = {}) {
  const client: FakeClient = {
    db: {},
    state: { connected: false, rows: [], ...state },
    listeners: new Set(),
    write: jest.fn(() => Promise.resolve('command')),
    connect: jest.fn(() => Promise.resolve()),
    replayRejected: jest.fn(() => Promise.resolve(0)),
    close: jest.fn(() => Promise.resolve()),
  };
  const set = (next: Partial<FakeState>) => {
    client.state = { ...client.state, ...next };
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

export function useSyncStatus() {
  return { connected: useFakeState()?.connected ?? false };
}

export function useQuery() {
  return { data: useFakeState()?.rows ?? [] };
}

export class SyncClient {
  constructor() {
    throw new Error('Jest has no PowerSync: pass `start` to AppSyncProvider');
  }
}
