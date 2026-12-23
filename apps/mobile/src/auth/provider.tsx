// SPDX-License-Identifier: AGPL-3.0-only
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { AppState } from 'react-native';
import { API_URL } from '../api-url';
import { createAuthApi } from './api';
import { deviceOf } from './device';
import { SessionManager, type SessionOptions, type SessionState } from './session';
import { createTokenStore, tokenMode } from './token-store';

/** How often a device that is offline tries to refresh again. */
const RETRY_MS = 30_000;

const SessionContext = createContext<SessionManager | undefined>(undefined);

/** Only one refresh at a time in all tabs of a browser: the second then uses the new cookie. */
function exclusiveOf(): SessionOptions['exclusive'] {
  const locks = globalThis.navigator?.locks;
  if (!locks) return undefined;
  return (work) => locks.request('dawwen.refresh', work);
}

export function SessionProvider({
  children,
  manager: given,
}: {
  children: ReactNode;
  /** For tests. */
  manager?: SessionManager;
}) {
  const [manager] = useState(
    () =>
      given ??
      new SessionManager({
        api: createAuthApi(API_URL, tokenMode()),
        store: createTokenStore(),
        device: deviceOf,
        exclusive: exclusiveOf(),
      }),
  );
  useEffect(() => {
    if (manager.current.status === 'loading') void manager.start();
  }, [manager]);
  const state = useSyncExternalStore(
    (listener) => manager.subscribe(listener),
    () => manager.current,
  );
  useRefreshWhenBack(manager, state);
  return <SessionContext value={manager}>{children}</SessionContext>;
}

/** Back in the app, or still offline: refresh silently, never show the sign-in screen for it (AC 1). */
function useRefreshWhenBack(manager: SessionManager, state: SessionState) {
  const isOffline = state.status === 'signed_in' && state.isOffline;
  useEffect(() => {
    const refresh = () => void manager.accessToken().catch(() => undefined);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    const timer = isOffline ? setInterval(refresh, RETRY_MS) : undefined;
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [manager, isOffline]);
}

export function useSessionManager(): SessionManager {
  const manager = useContext(SessionContext);
  if (!manager) throw new Error('useSession needs a SessionProvider above it');
  return manager;
}

export function useSession(): SessionState {
  const manager = useSessionManager();
  return useSyncExternalStore(
    (listener) => manager.subscribe(listener),
    () => manager.current,
  );
}
