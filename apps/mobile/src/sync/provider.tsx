// SPDX-License-Identifier: AGPL-3.0-only
// The local database of the signed-in user and its sync (02-architecture §3, T0.5-07), and the settings that every device
// of the user shares: `user_settings.theme`, `user_settings.locale`, and the digits and gender the texts use.
import {
  addressGenderSchema,
  localeSchema,
  numeralsSchema,
  themeSchema,
  type ThemeChoice,
} from '@dawwen/core/enums';
import { updateSettings } from '@dawwen/core/settings';
import type { Locale } from '@dawwen/i18n';
import { SyncProvider, useQuery, useSyncStatus } from '@dawwen/sync/react';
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
import { AppState } from 'react-native';
import { registerEraser } from '../auth/erase-local';
import { useSession, useSessionManager } from '../auth/provider';
import type { SessionManager } from '../auth/session';
import { DEFAULT_READER, useLanguageSetting, useLanguageSync } from '../i18n';
import { SyncedLockDefaults } from '../lock/provider';
import { useThemeSync } from '../theme';
import { DeviceLanguage } from './device-language';
import { OwnWrites } from './own-writes';
import type { StartSync, Sync } from './start';

/**
 * The sync client, the database and the commands load at the first start, after sign-in: the sign-in page, the first
 * route of the web app, does without them (06-quality §5).
 */
const startLater: StartSync = async (who, session) =>
  (await import('./start')).startSync(who, session);

/** The remote wipe loads the database's module too, which brings the sync client: it is not for the first route. */
const deleteLater = async (userId: string): Promise<void> =>
  (await import('./database')).deleteDatabase(userId);

/** The wait before the next try of a start that failed: 1 s, 2 s, 4 s … then once a minute. */
export function retryDelay(failures: number): number {
  return Math.min(1000 * 2 ** failures, 60_000);
}

/**
 * The sync of whoever is signed in: started at sign-in, closed at sign-out or when another user signs in. The rows stay
 * on the device for the next sign-in of the same user (F0.4). A start that fails (the Keychain or the Keystore did not
 * answer) is tried again after `retryDelay`, and at once when the app comes back to the foreground (`retryNow`).
 */
export class SyncSlot {
  private sync: Sync | undefined;
  private key: string | undefined;
  /** Counts starts and stops, so that a start that ends after the next one is dropped. */
  private generation = 0;
  /** Starts the sync of the current user again. */
  private restart: (() => Promise<Sync>) | undefined;
  private starting = false;
  /** The start that runs, settled or not: a database it opens late must be closed before it is deleted. */
  private opening: Promise<unknown> | undefined;
  private failing = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly start: StartSync,
    private readonly deleteFile: (userId: string) => Promise<void> = deleteLater,
  ) {}

  readonly get = (): Sync | undefined => this.sync;

  /** Whether the last start failed and the next one waits. */
  readonly isFailing = (): boolean => this.failing;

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
      void this.stop();
      this.key = key;
      if (!who) return;
      this.restart = () => this.start(who, session);
      this.launch();
    };
    const unsubscribe = session.subscribe(update);
    update();
    return () => {
      unsubscribe();
      this.key = undefined;
      void this.stop();
    };
  }

  /**
   * The remote wipe of `userId` (auth/erase-local.ts): empties the open database (so a tab that shares it sees nothing
   * either), closes it, waits for a start that is still opening one, then deletes the file and, on a phone, its key.
   */
  async erase(userId: string): Promise<void> {
    const sync = this.key?.split('/')[1] === userId ? this.sync : undefined;
    if (sync) await sync.client.db.disconnectAndClear().catch(() => undefined);
    await this.stop();
    await this.opening;
    await this.deleteFile(userId);
  }

  /** Tries a failed start again now, without waiting for its turn. */
  readonly retryNow = (): void => {
    if (this.failing && !this.starting) this.launch();
  };

  private launch(): void {
    const restart = this.restart;
    if (!restart) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    void this.begin(restart());
  }

  /** Opening the database takes a moment; a session that changed meanwhile closes what it opened. */
  private async begin(starting: Promise<Sync>): Promise<void> {
    const generation = ++this.generation;
    this.starting = true;
    // Settles once a database that opened too late is closed again.
    const opened = starting
      .then(async (sync) => {
        if (generation !== this.generation) await sync.client.close();
      })
      .catch(() => undefined);
    this.opening = opened;
    let sync: Sync;
    try {
      sync = await starting;
    } catch {
      if (generation === this.generation) this.fail();
      return;
    }
    if (generation !== this.generation) {
      await opened;
      return;
    }
    this.starting = false;
    this.failures = 0;
    this.failing = false;
    this.set(sync);
    // Offline, PowerSync keeps trying by itself. What an older build could not send goes again after an update.
    void sync.client
      .connect()
      .then(() => sync.client.replayRejected())
      .catch(() => undefined);
  }

  private fail(): void {
    this.starting = false;
    this.timer = setTimeout(() => this.launch(), retryDelay(this.failures));
    this.failures += 1;
    this.failing = true;
    this.notify();
  }

  /** Settles when the database is closed. */
  private stop(): Promise<void> {
    this.generation += 1;
    this.restart = undefined;
    this.starting = false;
    this.failures = 0;
    clearTimeout(this.timer);
    this.timer = undefined;
    const sync = this.sync;
    const wasFailing = this.failing;
    this.failing = false;
    if (sync) {
      this.set(undefined);
      return sync.client.close().catch(() => undefined);
    }
    if (wasFailing) this.notify();
    return Promise.resolve();
  }

  private set(sync: Sync | undefined): void {
    this.sync = sync;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

interface SyncStart {
  /** The database could not be opened; the next try waits (`SyncSlot`). */
  failed: boolean;
  retry: () => void;
}

const SyncStartContext = createContext<SyncStart>({ failed: false, retry: () => undefined });

/** Whether the sync of the signed-in user failed to start, for the sync status. */
export const useSyncStart = (): SyncStart => useContext(SyncStartContext);

/** Below `SessionProvider`. Screens read with `useQuery` and write with `useSyncClient().write()`. */
export function AppSyncProvider({
  children,
  start = startLater,
}: {
  children: ReactNode;
  /** For tests. */
  start?: StartSync;
}) {
  const manager = useSessionManager();
  const [slot] = useState(() => new SyncSlot(start));
  useEffect(() => slot.follow(manager), [slot, manager]);
  useEffect(() => registerEraser('sync-database', ({ userId }) => slot.erase(userId)), [slot]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') slot.retryNow();
    });
    return () => subscription.remove();
  }, [slot]);
  const sync = useSyncExternalStore(slot.subscribe, slot.get);
  const failed = useSyncExternalStore(slot.subscribe, slot.isFailing);
  const starting = useMemo(() => ({ failed, retry: slot.retryNow }), [failed, slot]);
  const session = useSession();
  const who = session.status === 'signed_in' ? session : undefined;
  return (
    <SyncStartContext.Provider value={starting}>
      <SyncProvider client={sync?.client}>
        {sync && who && <SyncedSettings sync={sync} userId={who.userId} deviceId={who.deviceId} />}
        {sync && who && <SyncedLockDefaults userId={who.userId} />}
        {children}
      </SyncProvider>
    </SyncStartContext.Provider>
  );
}

interface SettingsRow {
  theme: string | null;
  locale: string | null;
  numerals: string | null;
  address_gender: string | null;
}

type GeneralPatch = { theme?: ThemeChoice; locale?: Locale };

/**
 * The account's theme and language replace what this device chose (T0.5-07), and a choice here becomes the account's.
 * A change of the language also tells the server the language of this device, for its mails and pushes (T0.3-04).
 * Every text then uses the account's digits (D-062) and form of address (D-101) (F0.9 Language & region, T0.9-02).
 * While a choice here is still being stored, the row can show an older choice of this device: that one is not taken
 * back (T0.5-13).
 */
function SyncedSettings({
  sync: { client, api },
  userId,
  deviceId,
}: {
  sync: Sync;
  userId: string;
  deviceId: string;
}) {
  const theme = useThemeSync();
  const language = useLanguageSync();
  const { chosen } = useLanguageSetting();
  /** Read when the account's language arrives, without running that again for every choice. */
  const chosenNow = useRef(chosen);
  useEffect(() => {
    chosenNow.current = chosen;
  }, [chosen]);
  const { connected } = useSyncStatus();
  const { data } = useQuery<SettingsRow>(
    'SELECT theme, locale, numerals, address_gender FROM user_settings WHERE user_id = ?',
    [userId],
  );
  const row = data[0];
  /** Chosen before the first sync brought the row: written once it is there. */
  const waiting = useRef<GeneralPatch>({});
  const deviceLanguage = useMemo(
    () => new DeviceLanguage(deviceId, (locale) => api.setLocale(locale)),
    [deviceId, api],
  );
  useEffect(() => {
    deviceLanguage.resume();
    return () => deviceLanguage.stop();
  }, [deviceLanguage]);

  /** Whether the row is on the device now, for a write that the command refused. */
  const hasRowNow = useRef(false);
  const writer = useMemo(() => {
    const own: Record<keyof GeneralPatch, OwnWrites> = {
      theme: new OwnWrites(),
      locale: new OwnWrites(),
    };
    const write = (patch: GeneralPatch) => {
      const stored = client.write(updateSettings, { group: 'general', patch }).catch(() => {
        // Without the row the command finds nothing: the choice waits for it. With the row, the refusal stands, and
        // the screen takes the row's value once the write has settled.
        if (!hasRowNow.current) waiting.current = { ...waiting.current, ...patch };
      });
      for (const field of Object.keys(patch) as (keyof GeneralPatch)[]) own[field].track(stored);
    };
    return { write, own, sendLocale: (locale: Locale) => deviceLanguage.send(locale) };
  }, [client, deviceLanguage]);
  // The row's value of a field may be an echo of this device's own choice while one is being written (`OwnWrites`).
  const isWritingTheme = useSyncExternalStore(
    writer.own.theme.subscribe,
    writer.own.theme.isWriting,
  );
  const isWritingLocale = useSyncExternalStore(
    writer.own.locale.subscribe,
    writer.own.locale.isWriting,
  );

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
  const numerals = numeralsSchema.safeParse(row?.numerals).data ?? DEFAULT_READER.numerals;
  const gender = addressGenderSchema.safeParse(row?.address_gender).data;
  useEffect(() => {
    language.adoptReader({ numerals, gender });
  }, [language, numerals, gender]);
  // Signed out, or another user: the next texts are nobody's.
  useEffect(() => () => language.adoptReader(DEFAULT_READER), [language]);
  const hasRow = row !== undefined;
  useEffect(() => {
    hasRowNow.current = hasRow;
  }, [hasRow]);
  useEffect(() => {
    if (!hasRow) return;
    const pending = waiting.current;
    waiting.current = {};
    if (pending.theme === undefined && synced.theme && !isWritingTheme) {
      theme.adopt(synced.theme);
    }
    if (
      pending.locale === undefined &&
      synced.locale &&
      synced.locale !== chosenNow.current &&
      !isWritingLocale
    ) {
      language.adopt(synced.locale);
      // This device now speaks the account's language: so do its mails and pushes.
      writer.sendLocale(synced.locale);
    }
    if (Object.keys(pending).length > 0) writer.write(pending);
  }, [
    hasRow,
    synced.theme,
    synced.locale,
    isWritingTheme,
    isWritingLocale,
    theme,
    language,
    writer,
  ]);

  useEffect(() => {
    if (connected) deviceLanguage.retryNow();
  }, [connected, deviceLanguage]);

  return null;
}
