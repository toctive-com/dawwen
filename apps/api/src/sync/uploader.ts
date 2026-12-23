// SPDX-License-Identifier: AGPL-3.0-only
import type { CommandOutcome, DeviceSession, UploadRequest } from '@dawwen/core';

/** Runs an upload: `applyUpload()` of @dawwen/sync with the database, the clock and the ids of the server. */
export interface Uploader {
  upload: (session: DeviceSession, request: UploadRequest) => Promise<CommandOutcome[]>;
}

export const UPLOADER = Symbol('UPLOADER');
