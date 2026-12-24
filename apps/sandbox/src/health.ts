// SPDX-License-Identifier: AGPL-3.0-only
// The health check of the container: the sandbox has no network, so it writes a heartbeat file instead, and this
// fails when the file is older than 30 seconds.  node dist/health.js [/work/heartbeat]
import { stat, writeFile } from 'node:fs/promises';

export const HEARTBEAT_MAX_AGE_MS = 30_000;

export const writeHeartbeat = (path: string) =>
  writeFile(path, String(Date.now()), { mode: 0o600 });

export async function isAlive(path: string, now = Date.now()): Promise<boolean> {
  try {
    return now - (await stat(path)).mtimeMs < HEARTBEAT_MAX_AGE_MS;
  } catch {
    return false;
  }
}

/* v8 ignore start: the entry point */
if (process.argv[1]?.endsWith('health.js')) {
  process.exitCode = (await isAlive(process.argv[2] ?? '/work/heartbeat')) ? 0 : 1;
}
/* v8 ignore stop */
