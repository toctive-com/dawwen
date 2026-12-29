// SPDX-License-Identifier: AGPL-3.0-only
// The app lock of this device for the screens (F0.4 "App lock", D-045). Below `SessionProvider`: a sign-in opens it.
import { readSettings } from '@dawwen/core';
import { useQuery } from '@dawwen/sync/client';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useSessionManager } from '../auth/provider';
import { useI18n } from '../i18n';
import { followAppState } from './app-state';
import { type AuthPrompt, type AuthResult, LockController, type LockState } from './controller';
import { createAuthenticator, createLockStore } from './platform';
import type { LockChoice } from './policy';

const LockContext = createContext<LockController | undefined>(undefined);

export function AppLockProvider({
  children,
  controller,
}: {
  children: ReactNode;
  /** For tests. */
  controller?: LockController;
}) {
  const session = useSessionManager();
  const [lock] = useState(
    () =>
      controller ??
      new LockController({ store: createLockStore(), authenticator: createAuthenticator() }),
  );
  useEffect(() => {
    if (lock.current.status === 'checking') void lock.start();
    return followAppState(lock);
  }, [lock]);
  // A sign-in on this device opens the lock; a stored session read at a cold start does not.
  const previous = useRef(session.current.status);
  useEffect(
    () =>
      session.subscribe(() => {
        const status = session.current.status;
        if (status === 'signed_in' && previous.current === 'signed_out') lock.signedIn();
        previous.current = status;
      }),
    [session, lock],
  );
  return <LockContext value={lock}>{children}</LockContext>;
}

function useController(): LockController {
  const lock = useContext(LockContext);
  if (!lock) throw new Error('useAppLock needs an AppLockProvider above it');
  return lock;
}

export interface AppLock extends LockState {
  /** Shows the system prompt; the texts are in the language of the app. */
  unlock: () => Promise<AuthResult>;
  /** The device-local setting; `undefined` follows the account. Off or a longer wait asks for the owner first. */
  choose: (choice: LockChoice | undefined) => Promise<AuthResult>;
}

/**
 * The lock as the screens see it. A capture surface (record button overlay, quick capture, F1.1) reads `status`: while it
 * is not `unlocked` it records and saves, but shows no title, no Inbox and no reply (D-045, E1 F1.1 "App lock").
 */
export function useAppLock(): AppLock {
  const lock = useController();
  const { t } = useI18n();
  const state = useSyncExternalStore(lock.subscribe, lock.getSnapshot);
  return useMemo(() => {
    const prompt: AuthPrompt = { reason: t('lock.reason'), cancel: t('lock.cancel') };
    return {
      ...state,
      unlock: () => lock.unlock(prompt),
      choose: (choice) => lock.choose(choice, prompt),
    };
  }, [lock, state, t]);
}

interface SecurityRow {
  /** JSON text in the local database (02-architecture §3.4.2). */
  security_prefs: unknown;
}

/** The account's default (`user_settings.security_prefs`, 02 §2.14.2) as sync brings it. Below `AppSyncProvider`. */
export function SyncedLockDefaults({ userId }: { userId: string }) {
  const lock = useController();
  const { data } = useQuery<SecurityRow>(
    'SELECT security_prefs FROM user_settings WHERE user_id = ?',
    [userId],
  );
  const raw = data[0]?.security_prefs;
  useEffect(() => {
    if (raw === undefined) return;
    const prefs = readSettings('security_prefs', parse(raw));
    lock.adoptSynced({
      app_lock: prefs.app_lock,
      app_lock_after_min: prefs.app_lock_after_min,
    });
  }, [lock, raw]);
  return null;
}

function parse(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw ?? undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
