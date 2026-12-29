// SPDX-License-Identifier: AGPL-3.0-only
// Runs `docker compose` on a stack of this computer: docker-compose.yml with overlays on top, the public values of
// .env.example and the variables made from files of the repository (the PowerSync settings), so the containers always
// get the settings of the current checkout. Used by `pnpm dev:compose`, `pnpm e2e:compose`, `pnpm dev:objectstore` and
// the chaos scripts (tools/scripts/chaos/).
import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { join } from 'node:path';
import { COMPOSE_DIR, generatedEnv } from './coolify.ts';

/** One overlay, or several applied in order. */
export type Overlays = string | readonly string[];

function composeCall(
  overlays: Overlays,
  args: readonly string[],
): [string, string[], SpawnSyncOptions] {
  const files = ['docker-compose.yml', ...[overlays].flat()].flatMap((file) => [
    '--file',
    join(COMPOSE_DIR, file),
  ]);
  // Variables of the environment win over --env-file, so the generated ones replace the placeholders of .env.example.
  return [
    'docker',
    ['compose', '--env-file', join(COMPOSE_DIR, '.env.example'), ...files, ...args],
    { env: { ...process.env, ...generatedEnv() } },
  ];
}

/** Returns the exit code of `docker compose`. */
export function runLocalCompose(overlays: Overlays, args: readonly string[]): number {
  const [command, commandArgs, options] = composeCall(overlays, args);
  const { status, error } = spawnSync(command, commandArgs, { ...options, stdio: 'inherit' });
  if (error) throw error;
  return status ?? 1;
}

/**
 * `docker compose` with its output for the caller, such as `exec` of a command in a container. With `timeoutMs`, a call
 * that runs longer is killed and comes back with `timedOut` and status 124, like `timeout(1)`.
 */
export function captureLocalCompose(
  overlays: Overlays,
  args: readonly string[],
  { timeoutMs }: { timeoutMs?: number | undefined } = {},
): { status: number; stdout: string; stderr: string; timedOut?: boolean } {
  const [command, commandArgs, options] = composeCall(overlays, args);
  const { status, stdout, stderr, error } = spawnSync(command, commandArgs, {
    ...options,
    encoding: 'utf8',
    ...(timeoutMs === undefined ? {} : { timeout: timeoutMs, killSignal: 'SIGKILL' }),
  });
  if (error && (error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
    return { status: 124, stdout: stdout ?? '', stderr: stderr ?? '', timedOut: true };
  }
  if (error) throw error;
  return { status: status ?? 1, stdout, stderr };
}
