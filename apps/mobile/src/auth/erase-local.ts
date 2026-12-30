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
 * How long one eraser may take. A database that never closes (a stream that does not stop) must not keep the device
 * signed in with its data on screen while every request is refused: past this, the sign-out happens anyway.
 */
export const ERASER_TIMEOUT_MS = 15_000;

/**
 * Runs every eraser at once and waits for all of them, each at most `timeoutMs`. One that fails or takes too long does
 * not stop the others; the names of those come back, and are logged. Never rejects: the sign-out that follows must
 * happen anyway.
 */
export async function eraseLocalData(
  who: ErasedUser,
  timeoutMs = ERASER_TIMEOUT_MS,
): Promise<string[]> {
  const running = [...erasers].map(async ([name, eraser]) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => {
        resolve('late');
      }, timeoutMs);
    });
    try {
      const outcome = await Promise.race([eraser(who).then(() => 'done' as const), late]);
      return outcome === 'late' ? `${name} (timed out)` : undefined;
    } catch {
      return name;
    } finally {
      clearTimeout(timer);
    }
  });
  const failed = (await Promise.all(running)).filter((name) => name !== undefined);
  if (failed.length > 0) console.warn(`Local data not erased: ${failed.join(', ')}`);
  return failed;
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
