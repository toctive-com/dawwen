// SPDX-License-Identifier: AGPL-3.0-only
// Stub. The spool protocol, decoders and container arrive with T0.6-18 (02-architecture §8.1.2).

/** Operations a worker may request through the file spool. */
export const SANDBOX_OPERATIONS = ['audio.normalize', 'image.reencode', 'mime.parse'] as const;

export type SandboxOperation = (typeof SANDBOX_OPERATIONS)[number];

export function isSandboxOperation(value: unknown): value is SandboxOperation {
  return SANDBOX_OPERATIONS.some((operation) => operation === value);
}
