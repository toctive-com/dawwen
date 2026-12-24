// SPDX-License-Identifier: AGPL-3.0-only
// Runs a program on an untrusted file under a wall clock (02-architecture §8.1.2 item 3: `timeout --kill-after=5`).
import { spawn } from 'node:child_process';

export interface BoundedRun {
  /** The exit code, or null when a signal ended it. */
  code: number | null;
  signal: NodeJS.Signals | null;
  /** The wall clock ran out, or the output was too long, and the program was killed. */
  killed: 'wall' | 'output' | 'aborted' | null;
  stdout: string;
  /** The end of stderr, for the log. */
  stderr: string;
}

export interface BoundedOptions {
  wallMs: number;
  /** After SIGTERM, SIGKILL follows this much later. */
  killGraceMs: number;
  cwd: string;
  /** More stdout than this kills the program: a decoder that floods it is broken or hostile. */
  maxStdoutBytes?: number;
  /** Ends the program early, for a shutdown. */
  signal?: AbortSignal;
  /** Environment of the program; empty unless given. Never `process.env`. */
  env?: Record<string, string>;
}

const STDERR_TAIL = 4096;

/** Spawns without a shell, with an empty environment, and resolves when the program has exited. */
export function runBounded(
  file: string,
  args: readonly string[],
  options: BoundedOptions,
): Promise<BoundedRun> {
  const { wallMs, killGraceMs, cwd, maxStdoutBytes = 1024 * 1024, signal, env = {} } = options;
  return new Promise((resolve, reject) => {
    // A process group of its own, so a kill reaches anything it started as well.
    const child = spawn(file, args, {
      cwd,
      env,
      shell: false,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let killed: BoundedRun['killed'] = null;
    let hardKill: NodeJS.Timeout | undefined;
    const signalGroup = (name: NodeJS.Signals) => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, name);
      } catch {
        // Already gone.
      }
    };
    const stop = (reason: NonNullable<BoundedRun['killed']>) => {
      if (killed !== null) return;
      killed = reason;
      signalGroup('SIGTERM');
      hardKill = setTimeout(() => signalGroup('SIGKILL'), killGraceMs);
    };
    const wall = setTimeout(() => stop('wall'), wallMs);
    const onAbort = () => stop('aborted');
    if (signal?.aborted) onAbort();
    signal?.addEventListener('abort', onAbort);

    const stdout: Buffer[] = [];
    let stdoutBytes = 0;
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxStdoutBytes) stop('output');
      else stdout.push(chunk);
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL);
    });

    child.on('error', (error) => {
      clearTimeout(wall);
      clearTimeout(hardKill);
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    });
    child.on('close', (code, exitSignal) => {
      clearTimeout(wall);
      clearTimeout(hardKill);
      signal?.removeEventListener('abort', onAbort);
      resolve({
        code,
        signal: exitSignal,
        killed,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr,
      });
    });
  });
}
