// SPDX-License-Identifier: AGPL-3.0-only
// The app lock of one device (F0.4 "App lock", D-045): it follows the app between the screen and the background, keeps
// what must survive a killed app in the device's secure store, and opens only after the OS confirmed the owner.
import {
  effectiveLock,
  type EffectiveLock,
  isLoosening,
  type LockChoice,
  type LockRecord,
  parseRecord,
  serializeRecord,
  shouldLock,
  type SyncedLock,
} from './policy';

/** `checking`: the record of the last run is being read; nothing is shown meanwhile. */
export type LockStatus = 'checking' | 'unlocked' | 'locked';

export type AuthResult = 'success' | 'cancelled' | 'failed' | 'unavailable';

/** The texts of the system prompt, in the language of the app. */
export interface AuthPrompt {
  reason: string;
  cancel: string;
}

/** The biometrics or passcode of the operating system; the app keeps no passcode of its own. */
export interface Authenticator {
  /** Whether this device can confirm its owner at all: a passcode, a fingerprint or a face is set up. */
  isAvailable: () => Promise<boolean>;
  authenticate: (prompt: AuthPrompt) => Promise<AuthResult>;
}

/** One entry of the Keychain/Keystore (phones) or of the system keychain (desktop). */
export interface LockStore {
  read: () => Promise<string | null>;
  write: (value: string) => Promise<void>;
}

export interface LockState {
  status: LockStatus;
  /** The app is not on the screen: the app switcher must show a blank cover, never the notes. */
  isCovered: boolean;
  /** This device cannot confirm its owner (no passcode set, web, no OS prompt on this desktop): no lock. */
  isAvailable: boolean;
  isAuthenticating: boolean;
  lock: EffectiveLock;
  /** The device-local choice; `undefined` follows the account's default. */
  override: LockChoice | undefined;
}

export interface LockControllerOptions {
  store: LockStore;
  authenticator: Authenticator;
  now?: () => number;
}

export class LockController {
  private state: LockState = {
    status: 'checking',
    isCovered: false,
    isAvailable: false,
    isAuthenticating: false,
    lock: effectiveLock(undefined),
    override: undefined,
  };
  private record: LockRecord = { isLocked: false };
  private writing: Promise<void> = Promise.resolve();
  private isStarted = false;
  /** Signed in while `start()` read: the new session proves the owner, whatever the record says. */
  private isSignedInDuringStart = false;
  private isRechecking = false;
  private readonly listeners = new Set<() => void>();
  private readonly store: LockStore;
  private readonly authenticator: Authenticator;
  private readonly now: () => number;

  constructor({ store, authenticator, now = () => Date.now() }: LockControllerOptions) {
    this.store = store;
    this.authenticator = authenticator;
    this.now = now;
  }

  get current(): LockState {
    return this.state;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): LockState => this.state;

  /** A cold start: reads what the last run left. Until it answers the status is `checking`. */
  async start(): Promise<void> {
    // Once per process: React may run the effect that starts it twice.
    if (this.isStarted) return;
    this.isStarted = true;
    const [raw, isAvailable] = await Promise.all([
      this.store.read().catch(() => null),
      // A check that fails counts as a device that can lock: the lock fails closed.
      this.authenticator.isAvailable().catch(() => true),
    ]);
    const record = parseRecord(raw);
    // What happened while this was reading, kept in memory only: a background (a capture started the app behind the
    // lock screen, or the desktop's keychain prompt took the focus), a lock, or the account's default from sync.
    const sinceStart = this.record;
    const synced = sinceStart.synced ?? record?.synced;
    const lock = effectiveLock(record?.override, synced);
    // The decision is about the stored absence alone: a newer background time must never shorten it. It is kept even
    // on a device that cannot lock now, so that it still holds once the device can again.
    const wouldLock =
      !this.isSignedInDuringStart &&
      (sinceStart.isLocked || shouldLock(record, lock, this.now(), { isColdStart: true }));
    // Still in the background: the absence goes on from the older of the two times, for the next resume.
    const stillAway =
      sinceStart.backgroundAt === undefined
        ? undefined
        : (record?.backgroundAt ?? sinceStart.backgroundAt);
    this.record = { ...record, synced, isLocked: wouldLock, backgroundAt: stillAway };
    this.set({
      status: isAvailable && wouldLock ? 'locked' : 'unlocked',
      isAvailable,
      lock,
      override: this.record.override,
    });
    this.persist();
  }

  /** A sign-in on this device: whoever typed the code or used the passkey is the owner. */
  signedIn(): void {
    this.record = { ...this.record, isLocked: false, backgroundAt: undefined };
    if (this.state.status === 'checking') {
      this.isSignedInDuringStart = true;
      return;
    }
    this.set({ status: 'unlocked' });
    this.persist();
  }

  /** The app left the screen: iOS shows the app switcher, Android and the desktop hid it. */
  covered(): void {
    if (!this.state.isCovered) this.set({ isCovered: true });
  }

  /**
   * The app went to the background. The unlock prompt itself may send it there (Android's passcode screen is another
   * activity), so while the locked app asks for the owner the timer does not start: it is locked already. A prompt of
   * the setting does not stop the timer, because the app behind it is open.
   */
  backgrounded({ isCovered = true }: { isCovered?: boolean } = {}): void {
    if (isCovered) this.covered();
    if (this.state.isAuthenticating && this.state.status === 'locked') return;
    // Already counting: another app took the focus first, then the window was hidden.
    if (this.record.backgroundAt !== undefined) return;
    this.record = {
      ...this.record,
      backgroundAt: this.now(),
      isLocked: this.state.status === 'locked' || this.record.isLocked,
    };
    this.persist();
  }

  /** Back on the screen: locks when the time is up. */
  resumed(): void {
    const changes: Partial<LockState> = { isCovered: false };
    if (this.state.status === 'unlocked' && this.state.isAvailable) {
      const isLocked = shouldLock(this.record, this.state.lock, this.now());
      if (isLocked) changes.status = 'locked';
      this.record = { ...this.record, isLocked, backgroundAt: undefined };
      this.persist();
    }
    this.set(changes);
    // A device that could not lock may have a screen lock now (a passcode set, a check that failed once).
    if (this.state.status === 'unlocked' && !this.state.isAvailable) void this.recheck();
  }

  private async recheck(): Promise<void> {
    if (this.isRechecking) return;
    this.isRechecking = true;
    try {
      const isAvailable = await this.authenticator.isAvailable().catch(() => true);
      if (!isAvailable || this.state.isAvailable || this.state.status !== 'unlocked') return;
      // The absence that was counted meanwhile, and a lock kept from the start, now apply.
      const isLocked = shouldLock(this.record, this.state.lock, this.now());
      this.record = { ...this.record, isLocked, backgroundAt: undefined };
      this.set({ isAvailable: true, ...(isLocked && { status: 'locked' as const }) });
      this.persist();
    } finally {
      this.isRechecking = false;
    }
  }

  /** Asks the OS for biometrics or the device passcode, and opens on success. */
  async unlock(prompt: AuthPrompt): Promise<AuthResult> {
    if (this.state.status !== 'locked') return 'success';
    const result = await this.authenticate(prompt);
    if (result === 'success') {
      this.open({ isAvailable: true });
      return result;
    }
    if (result !== 'unavailable') return result;
    // "Unavailable" also covers a sensor that is busy, a polkit agent that was killed or a D-Bus timeout. Only a device
    // that really has no screen lock any more opens, because keeping it shut would lock the owner out.
    const isStillAvailable = await this.authenticator.isAvailable().catch(() => true);
    if (isStillAvailable) return 'failed';
    this.open({ isAvailable: false });
    return result;
  }

  private open({ isAvailable }: { isAvailable: boolean }): void {
    this.record = { ...this.record, isLocked: false, backgroundAt: undefined };
    this.set({ status: 'unlocked', isAvailable });
    this.persist();
  }

  /** The device-local choice ("on this device only"); off or a longer wait asks for the owner first. */
  async choose(override: LockChoice | undefined, prompt: AuthPrompt): Promise<AuthResult> {
    const next = effectiveLock(override, this.record.synced);
    if (isLoosening(this.state.lock, next) && this.state.isAvailable) {
      const result = await this.authenticate(prompt);
      if (result !== 'success') return result;
    }
    this.record = { ...this.record, override };
    this.set({ override, lock: next });
    this.persist();
    return 'success';
  }

  /** The account's default arrived by sync (`user_settings.security_prefs`). */
  adoptSynced(synced: SyncedLock): void {
    const known = this.record.synced;
    if (
      known?.app_lock === synced.app_lock &&
      known.app_lock_after_min === synced.app_lock_after_min
    ) {
      return;
    }
    this.record = { ...this.record, synced };
    this.set({ lock: effectiveLock(this.record.override, synced) });
    this.persist();
  }

  private async authenticate(prompt: AuthPrompt): Promise<AuthResult> {
    if (this.state.isAuthenticating) return 'cancelled';
    this.set({ isAuthenticating: true });
    try {
      return await this.authenticator.authenticate(prompt).catch(() => 'failed' as const);
    } finally {
      this.set({ isAuthenticating: false });
    }
  }

  /**
   * In order, so that an older record never overwrites a newer one. A failed write keeps the lock in memory only. While
   * `start()` reads, nothing is written: the stored record (a lock among it) must survive a process killed meanwhile.
   */
  private persist(): void {
    if (this.state.status === 'checking') return;
    const value = serializeRecord(this.record);
    this.writing = this.writing.then(() => this.store.write(value)).catch(() => undefined);
  }

  /** Resolves once every record written so far is stored, for tests. */
  flushed(): Promise<void> {
    return this.writing;
  }

  private set(changes: Partial<LockState>): void {
    this.state = { ...this.state, ...changes };
    for (const listener of this.listeners) listener();
  }
}
