// SPDX-License-Identifier: AGPL-3.0-only
// The sandbox process: one per lane, no network, no secrets (02-architecture §8.1.2 item 2). It serves its spool until
// SIGTERM, one job at a time, and writes a heartbeat that `health.js` checks.
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseEnv } from '@dawwen/core';
import { type Env, envSchema } from './env.js';
import { writeHeartbeat } from './health.js';
import { Spool } from './spool.js';

/** The long lane yields the CPU to everything else (02 §8.1.1: `nice 15`). Children inherit it. */
export const LANE_NICENESS = { short: 0, long: 15 } as const;

const log = (line: Record<string, unknown>) =>
  process.stdout.write(
    `${JSON.stringify({ time: new Date().toISOString(), service: 'sandbox', ...line })}\n`,
  );

/**
 * Kills every process of this user but this one (Linux leaves out the caller and PID 1). Only in the container, where
 * PID 1 is Compose's init and the parent of this process: anywhere else it would end the user's other programs.
 */
export function reapStrays(kill: typeof process.kill = process.kill.bind(process)): void {
  try {
    kill(-1, 'SIGKILL');
  } catch {
    // ESRCH: nothing else runs.
  }
}

export const inContainer = (ppid = process.ppid) => ppid === 1;

export async function serve(env: Env, signal: AbortSignal): Promise<void> {
  setPriority(LANE_NICENESS[env.SANDBOX_LANE]);
  const spool = new Spool({
    lane: env.SANDBOX_LANE,
    spoolDir: env.SPOOL_DIR,
    workDir: env.WORK_DIR,
    tools: { ffmpeg: env.FFMPEG_PATH, ffprobe: env.FFPROBE_PATH },
    log,
    reap: inContainer() ? () => reapStrays() : undefined,
  });
  const heartbeat = join(env.WORK_DIR, 'heartbeat');
  await writeHeartbeat(heartbeat);
  const beat = setInterval(() => void writeHeartbeat(heartbeat).catch(() => undefined), 5000);
  log({ level: 'info', msg: 'Sandbox ready', lane: env.SANDBOX_LANE });
  try {
    while (!signal.aborted) {
      const [job] = await spool.pending();
      if (job === undefined) {
        await sleep(env.POLL_MS, undefined, { signal }).catch(() => undefined);
        continue;
      }
      await spool.process(job, signal);
    }
  } finally {
    clearInterval(beat);
  }
}

/* v8 ignore start: the entry point */
if (process.argv[1]?.endsWith('index.js')) {
  const env = parseEnv(envSchema, process.env);
  const stop = new AbortController();
  for (const name of ['SIGTERM', 'SIGINT'] as const) process.once(name, () => stop.abort());
  await serve(env, stop.signal);
  log({ level: 'info', msg: 'Sandbox stopped' });
}
/* v8 ignore stop */
