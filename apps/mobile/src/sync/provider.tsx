// SPDX-License-Identifier: AGPL-3.0-only
// The local database of the signed-in user and its sync (02-architecture §3, T0.5-07), and the settings that every device
// of the user shares: `user_settings.theme` and `user_settings.locale`.
import { localeSchema, themeSchema, type ThemeChoice, updateSettings } from '@dawwen/core';
import type { Locale } from '@dawwen/i18n';
import { SyncProvider, useQuery, useSyncStatus } from '@dawwen/sync/client';
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSession, useSessionManager } from '../auth/provider';
import type { SessionManager } from '../auth/session';
import { useLanguageSync } from '../i18n';
import { useThemeSync } from '../theme';
import { type StartSync, type Sync, startSync } from './start';

/**
 * The sync of whoever is signed in: started at sign-in, closed at sign-out or when another user signs in. The rows stay
 * on the device for the next sign-in of the same user (F0.4).
 */
export class SyncSlot {
  private sync: Sync | undefined;
  private key: string | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly start: StartSync) {}

  readonly get = (): Sync | undefined => this.sync;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Follows the session until the returned function is called, which also closes the sync. */
  follow(session: SessionManager): () => void {
    const update = () => {
      const state = session.current;
      const who = state.status === 'signed_in' ? state : undefined;
      const key = who && `${who.tenantId}/${who.userId}/${who.deviceId}`;
      if (key === this.key) return;
      this.stop();
      this.key = key;
      if (who) this.begin(this.start(who, session));
    };
    const unsubscribe = session.subscribe(update);
    update();
    return () => {
      unsubscribe();
      this.key = undefined;
      this.stop();
    };
  }

  private begin(sync: Sync | undefined): void {
    if (!sync) return;
    this.set(sync);
    // Offline, PowerSync keeps trying by itself. What an older build could not send goes again after an update.
    void sync.client
      .connect()
      .then(() => sync.client.replayRejected())
      .catch(() => undefined);
  }

  private stop(): void {
    const sync = this.sync;
    if (!sync) return;
    this.set(undefined);
    void sync.client.close().catch(() => undefined);
  }

  private set(sync: Sync | undefined): void {
    this.sync = sync;
    for (const listener of this.listeners) listener();
  }
}

/** Below `SessionProvider`. Screens read with `useQuery` and write with `useSyncClient().write()`. */
export function AppSyncProvider({
  children,
  start = startSync,
}: {
  children: ReactNode;
  /** For tests. */
  start?: StartSync;
}) {
  const manager = useSessionManager();
  const [slot] = useState(() => new SyncSlot(start));
  useEffect(() => slot.follow(manager), [slot, manager]);
  const sync = useSyncExternalStore(slot.subscribe, slot.get);
  const session = useSession();
  const userId = session.status === 'signed_in' ? session.userId : undefined;
  return (
    <SyncProvider client={sync?.client}>
      {sync && userId && <SyncedSettings sync={sync} userId={userId} />}
      {children}
    </SyncProvider>
  );
}

interface SettingsRow {
  theme: string | null;
  locale: string | null;
}

type GeneralPatch = { theme?: ThemeChoice; locale?: Locale };

/**
 * The account's theme and language replace what this device chose (T0.5-07), and a choice here becomes the account's.
 * A change of the language also tells the server the language of this device, for its mails and pushes (T0.3-04).
 */
function SyncedSettings({ sync: { client, api }, userId }: { sync: Sync; userId: string }) {
  const theme = useThemeSync();
  const language = useLanguageSync();
  const { connected } = useSyncStatus();
  const { data } = useQuery<SettingsRow>(
    'SELECT theme, locale FROM user_settings WHERE user_id = ?',
    [userId],
  );
  const row = data[0];
  /** Chosen before the first sync brought the row: written once it is there. */
  const waiting = useRef<GeneralPatch>({});
  /** `devices.locale` that the server has not confirmed yet. */
  const unsent = useRef<Locale>(undefined);

  const writer = useMemo(() => {
    const write = (patch: GeneralPatch) => {
      client.write(updateSettings, { group: 'general', patch }).catch(() => {
        waiting.current = { ...waiting.current, ...patch };
      });
    };
    const sendLocale = (locale: Locale) => {
      unsent.current = locale;
      api.setLocale(locale).then(
        () => {
          if (unsent.current === locale) unsent.current = undefined;
        },
        // Offline: sent again when the stream is back.
        () => undefined,
      );
    };
    return { write, sendLocale };
  }, [client, api]);

  useEffect(() => {
    theme.setWriter((choice) => writer.write({ theme: choice }));
    language.setWriter((locale) => {
      writer.write({ locale });
      writer.sendLocale(locale);
    });
    return () => {
      theme.setWriter(undefined);
      language.setWriter(undefined);
    };
  }, [theme, language, writer]);

  const synced = {
    theme: themeSchema.safeParse(row?.theme).data,
    locale: localeSchema.safeParse(row?.locale).data,
  };
  const hasRow = row !== undefined;
  useEffect(() => {
    if (!hasRow) return;
    const pending = waiting.current;
    waiting.current = {};
    if (pending.theme === undefined && synced.theme) theme.adopt(synced.theme);
    if (pending.locale === undefined && synced.locale) language.adopt(synced.locale);
    if (Object.keys(pending).length > 0) writer.write(pending);
  }, [hasRow, synced.theme, synced.locale, theme, language, writer]);

  useEffect(() => {
    if (connected && unsent.current) writer.sendLocale(unsent.current);
  }, [connected, writer]);

  return null;
}
