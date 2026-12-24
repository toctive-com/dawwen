// SPDX-License-Identifier: AGPL-3.0-only
// The sandbox process: one per lane, no network, no secrets (02-architecture §8.1.2 item 2). It serves its spool until
// SIGTERM, one job at a time, and writes a heartbeat that `health.js` checks.
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseEnv, SANDBOX_UID } from '@dawwen/core';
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
 * Kills every process of this user but this one (Linux leaves out the caller and PID 1). Only where `reapDecision`
 * allows it: anywhere else it would end the user's other programs.
 */
export function reapStrays(kill: typeof process.kill = process.kill.bind(process)): void {
  try {
    kill(-1, 'SIGKILL');
  } catch {
    // ESRCH: nothing else runs.
  }
}

export interface ProcessIdentity {
  uid: number;
  ppid: number;
}

export type ReapDecision = { reap: true } | { reap: false; why: string };

/**
 * Whether `kill(-1)` is safe here: only as the sandbox's own user, which no other service uses, never as root (which
 * would reach every process it can see), and only in the container, where PID 1 is Compose's init and the parent. Run
 * as the worker's user under systemd, for example, it would otherwise kill the worker.
 */
export function reapDecision({ uid, ppid }: ProcessIdentity): ReapDecision {
  if (uid === 0) return { reap: false, why: 'runs as root' };
  if (uid !== SANDBOX_UID) return { reap: false, why: `runs as user ${uid}, not ${SANDBOX_UID}` };
  if (ppid !== 1)
    return { reap: false, why: `its parent is process ${ppid}, not the init of a container` };
  return { reap: true };
}

/* v8 ignore next 2: getuid exists on every system the sandbox runs on */
const currentIdentity = (): ProcessIdentity => ({
  uid: process.getuid?.() ?? -1,
  ppid: process.ppid,
});

export async function serve(
  env: Env,
  signal: AbortSignal,
  identity: ProcessIdentity = currentIdentity(),
): Promise<void> {
  setPriority(LANE_NICENESS[env.SANDBOX_LANE]);
  const decision = reapDecision(identity);
  if (!decision.reap) {
    log({ level: 'warn', msg: 'Sandbox will not reap stray processes', reason: decision.why });
  }
  const spool = new Spool({
    lane: env.SANDBOX_LANE,
    spoolDir: env.SPOOL_DIR,
    workDir: env.WORK_DIR,
    tools: { ffmpeg: env.FFMPEG_PATH, ffprobe: env.FFPROBE_PATH },
    log,
    reap: decision.reap ? () => reapStrays() : undefined,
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
  // What the sandbox and its programs write in out/ the worker reads and deletes through the group; others get nothing.
  process.umask(0o007);
  const stop = new AbortController();
  for (const name of ['SIGTERM', 'SIGINT'] as const) process.once(name, () => stop.abort());
  await serve(env, stop.signal);
  log({ level: 'info', msg: 'Sandbox stopped' });
}
/* v8 ignore stop */
