// SPDX-License-Identifier: AGPL-3.0-only
// The capture files in the remote wipe (auth/erase-local.ts): every audio file, recording in progress and sidecar of the
// capture directory, whichever store holds them. Never called for a sign-out or a refused refresh: those keep the files
// for upload after the next sign-in (F0.4, F1.2).
import { openCaptureBackend } from './backend';

export async function eraseCaptureFiles(): Promise<void> {
  const backend = await openCaptureBackend();
  for (const name of await backend.list()) await backend.remove(name);
}
