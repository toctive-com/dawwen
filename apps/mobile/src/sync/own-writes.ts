// SPDX-License-Identifier: AGPL-3.0-only
// This device's writes of one synced setting, such as `user_settings.theme`, while the local database stores them
// (T0.5-13).

/**
 * Whether a write of this device to a setting is still being stored. Meanwhile the row that `useQuery` shows can be an
 * echo of an earlier write of the same setting, older than the choice on the screen: it is not the account's value, and
 * taking it would put the screen back on that older choice. Once the last write is stored, the row holds this device's
 * latest choice, and what changes it after that comes from elsewhere.
 */
export class OwnWrites {
  private inFlight = 0;

  get isWriting(): boolean {
    return this.inFlight > 0;
  }

  /** Counts the write until it settles, stored or refused. */
  track(write: Promise<unknown>): void {
    this.inFlight += 1;
    const settle = () => {
      this.inFlight -= 1;
    };
    write.then(settle, settle);
  }
}
