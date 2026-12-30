// SPDX-License-Identifier: AGPL-3.0-only
// The remote wipe of F0.4 ("Revoke = remote wipe, and only then", T0.4-09): what this device deletes when the server says
// the owner revoked it, signed out everywhere or deleted the account. Only `SessionManager` starts it, and only for the
// server's flag (session.ts); nothing else on the device may call `eraseLocalData`.
//
// Each part of the app that keeps data of the user on the device registers an eraser for it: the sync database and its
// key (sync/provider.tsx), the capture files and the language waiting for upload (below). A later feature that keeps more
// (drafts, the widget snapshot, a paired watch's or share extension's capture credential) adds its own.

/** Who was signed in on this device. */
export interface ErasedUser {
  userId: string;
  tenantId: string;
  deviceId: string;
}

export type Eraser = (who: ErasedUser) => Promise<void>;

const erasers = new Map<string, Eraser>();

/** Adds an eraser under `name`, replacing one of that name. Returns its removal. */
export function registerEraser(name: string, eraser: Eraser): () => void {
  erasers.set(name, eraser);
  return () => {
    if (erasers.get(name) === eraser) erasers.delete(name);
  };
}

/**
 * Runs every eraser at once and waits for all of them. One that fails does not stop the others; the names of the ones
 * that failed come back, for the log. Never rejects: the sign-out that follows must happen anyway.
 */
export async function eraseLocalData(who: ErasedUser): Promise<string[]> {
  const running = [...erasers].map(async ([name, eraser]) => {
    try {
      await eraser(who);
      return undefined;
    } catch {
      return name;
    }
  });
  return (await Promise.all(running)).filter((name) => name !== undefined);
}

// Loaded only when a wipe runs: the first route does not carry the capture store.
registerEraser('capture-files', async () => {
  const { eraseCaptureFiles } = await import('../capture/erase');
  await eraseCaptureFiles();
});
registerEraser('unsent-locale', async ({ deviceId }) => {
  const { unsentLocaleStore } = await import('../sync/unsent-locale');
  unsentLocaleStore(deviceId).write(null);
});
