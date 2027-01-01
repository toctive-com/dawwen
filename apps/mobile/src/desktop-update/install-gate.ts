// SPDX-License-Identifier: AGPL-3.0-only
// When an update may install (02-architecture §9.1, "Key survival across updates"): never while commands wait for their
// upload, because an update of an unsigned build may cost the key of the local database, and the queue lives in it.
import type { SyncState } from '@dawwen/sync/status';

/** `uploading`: the queue is being sent, wait. `offline`: it cannot be sent now, so the update waits for the network. */
export type InstallGate = 'ready' | 'uploading' | 'offline';

/** Signed out there is no queue: `useSyncStatus()` then gives the idle state, with nothing pending. */
export function installGate({
  pending,
  connected,
}: Pick<SyncState, 'pending' | 'connected'>): InstallGate {
  if (pending === 0) return 'ready';
  return connected ? 'uploading' : 'offline';
}
