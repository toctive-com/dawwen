// SPDX-License-Identifier: AGPL-3.0-only
import type {
  AudioMeta,
  ImageMeta,
  MimeMeta,
  RejectionReason,
  SandboxLane,
  SandboxOutput,
} from '@dawwen/core';

/** A refusal: the job ends `rejected` with this reason, and the file is never opened again. */
export class Rejection extends Error {
  constructor(readonly reason: RejectionReason) {
    super(`rejected: ${reason}`);
    this.name = 'Rejection';
  }
}

export interface Done {
  outputs: SandboxOutput[];
  meta: AudioMeta | ImageMeta | MimeMeta;
}

/** Where a job reads and writes. Every path is the sandbox's own, never one from the request. */
export interface JobPaths {
  /** `in/<job>/input`. */
  input: string;
  /** `out/<job>/`, empty when the job starts. */
  outDir: string;
  /** A private directory on the tmpfs, deleted after the job. */
  workDir: string;
}

export interface JobContext extends JobPaths {
  lane: SandboxLane;
  /** Ends a running program early, for a shutdown. */
  signal: AbortSignal;
}
