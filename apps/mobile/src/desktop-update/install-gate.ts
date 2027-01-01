// SPDX-License-Identifier: AGPL-3.0-only
// When an update may install (02-architecture §9.1, "Key survival across updates"): never while commands wait for their
// upload, because an update of an unsigned build may cost the key of the local database, and the queue lives in it. The
// queue is asked before the download and again before the install, since it can grow while the download runs.

/**
 * What the install waits for. `uploading`: the queue is being sent. `offline`: it cannot be sent now. `starting`: the
 * queue has not been counted yet (the database is not open), which never counts as empty.
 */
export type QueueWait = 'uploading' | 'offline' | 'starting';

/** `pending`: the commands in the queue, `undefined` when nobody could count them. `undefined` result: go on. */
export function queueWait(pending: number | undefined, connected: boolean): QueueWait | undefined {
  if (pending === undefined) return 'starting';
  if (pending === 0) return undefined;
  return connected ? 'uploading' : 'offline';
}

export interface QueueSource {
  /** Signed out there is no queue at all. */
  signedIn: boolean;
  client: { pendingCommands: () => Promise<number>; syncNow: () => Promise<void> } | undefined;
}

/** Reads the queue from the database, not from the last status, which is zero before its first count. */
export async function countQueue({ signedIn, client }: QueueSource): Promise<number | undefined> {
  if (!client) return signedIn ? undefined : 0;
  return client.pendingCommands().catch(() => undefined);
}
