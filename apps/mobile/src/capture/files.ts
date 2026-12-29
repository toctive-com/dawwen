// SPDX-License-Identifier: AGPL-3.0-only
// The one capture file store of the app (store.ts), on the platform's directory (backend.ts, backend.native.ts).
import { openCaptureBackend } from './backend';
import { CaptureFileStore } from './store';

let opened: Promise<CaptureFileStore> | undefined;

export function captureFiles(): Promise<CaptureFileStore> {
  opened ??= openCaptureBackend().then(
    (backend) => new CaptureFileStore(backend),
    (error: unknown) => {
      // The next call tries again, for example after the browser left a private window's limits.
      opened = undefined;
      throw error;
    },
  );
  return opened;
}
