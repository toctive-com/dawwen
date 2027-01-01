// SPDX-License-Identifier: AGPL-3.0-only
// This device's writes of one synced setting, such as `user_settings.theme`, while the local database stores them
// (T0.5-13).

/**
 * Whether a write of this device to a setting is still being stored. Meanwhile the row that `useQuery` shows can be an
 * echo of an earlier write of the same setting, older than the choice on the screen: it is not the account's value, and
 * taking it would put the screen back on that older choice. When the last write settles, subscribers hear it, so the row
 * is read again then: it may have changed meanwhile from elsewhere, such as another tab on the same database.
 */
export class OwnWrites {
  private inFlight = 0;
  private readonly listeners = new Set<() => void>();

  /** For `useSyncExternalStore`. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly isWriting = (): boolean => this.inFlight > 0;

  /** Counts the write until it settles, stored or refused. */
  track(write: Promise<unknown>): void {
    this.inFlight += 1;
    if (this.inFlight === 1) this.notify();
    const settle = () => {
      this.inFlight -= 1;
      if (this.inFlight === 0) this.notify();
    };
    write.then(settle, settle);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
