// SPDX-License-Identifier: AGPL-3.0-only
// What sync looks like to the user (docs/plan F0.5 "Sync status UX", T0.5-10): the state of the indicator, the commands
// that wait for an update of the app, and when the `sync_rejected` notice is due. No PowerSync here, so the app's tests
// can use it as it is.

/** What a screen may know about sync. */
export interface SyncState {
  /** A stream to PowerSync is open. */
  connected: boolean;
  connecting: boolean;
  uploading: boolean;
  downloading: boolean;
  /** The device has had all its data at least once. */
  hasSynced: boolean;
  /** The end of the last complete download, as an ISO time. */
  lastSyncedAt: string | undefined;
  /** Commands that wait for their upload. */
  pending: number;
  /** Commands that this build could not send; they go again after an update (§3.4 rule 15). */
  kept: number;
  /** The server refused this build (`426 E_CLIENT_TOO_OLD`): show "update required". */
  updateRequired: boolean;
  /**
   * Some of the kept commands were refused with a whole batch (`426`) or held back behind one, so every new change waits
   * too until an update. Known from the device's own rows, also offline and before the server answers again.
   */
  heldForUpdate: boolean;
  /** The last upload failed, and PowerSync will try again. */
  uploadFailed: boolean;
  /** The last download or attempt to connect failed, and PowerSync will try again. */
  downloadFailed: boolean;
}

/** Before the first report of the database, and above a `SyncProvider` without a client. */
export const IDLE_SYNC_STATE: SyncState = Object.freeze({
  connected: false,
  connecting: false,
  uploading: false,
  downloading: false,
  hasSynced: false,
  lastSyncedAt: undefined,
  pending: 0,
  kept: 0,
  updateRequired: false,
  heldForUpdate: false,
  uploadFailed: false,
  downloadFailed: false,
});

/**
 * Commands that only an update of the app can send ("N تعديلات مستنية تحديث", §3.4 rule 15). A `426` moves the queue into
 * `local_rejected_commands` as it is refused (F0.5 AC 12), so these are the kept ones; what still waits in the queue has
 * not been refused yet.
 */
export const waitingForUpdate = (state: SyncState): number => state.kept;

export type SyncIndicator = 'synced' | 'syncing' | 'offline' | 'error';

/**
 * The one word of the indicator. `error` is what waiting does not fix by itself: the server refuses this build, commands
 * wait for an update, or the stream works but the uploads fail. A device that cannot reach PowerSync is `offline`, whatever the reason.
 */
export function syncIndicator(state: SyncState): SyncIndicator {
  // Edits that only an update can send are not on the server: never "synced" while they wait (§3.4 rule 15).
  if (state.updateRequired || waitingForUpdate(state) > 0) return 'error';
  if (!state.connected) {
    // The first attempt after the start, before anything failed.
    return state.connecting && !state.downloadFailed ? 'syncing' : 'offline';
  }
  if (state.uploadFailed) return 'error';
  const isBusy = state.uploading || state.downloading || state.pending > 0 || !state.hasSynced;
  return isBusy ? 'syncing' : 'synced';
}

/**
 * Whether the device raises `sync_rejected` (§3.4 rules 4 and 15) between two states: when commands begin to wait for an
 * update, refused by the server one by one or as a batch of a refused build. Once while the build is refused (the banner
 * says why) or its changes are held back: every further change waits for the same update. Not for what was kept before this start (`previous` is the
 * idle state then), and not for ordinary refusals, whose change the screen undoes in front of the user.
 */
export function isRejectedNoticeDue(previous: SyncState, next: SyncState): boolean {
  if (previous === IDLE_SYNC_STATE) return false;
  if (waitingForUpdate(next) <= waitingForUpdate(previous)) return false;
  return !previous.heldForUpdate && !(previous.updateRequired && waitingForUpdate(previous) > 0);
}
