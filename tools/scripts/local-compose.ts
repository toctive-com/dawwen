// SPDX-License-Identifier: AGPL-3.0-only
// Runs `docker compose` on a stack of this computer: docker-compose.yml with an overlay on top, the public values of
// .env.example and the variables made from files of the repository (the PowerSync settings), so the containers always
// get the settings of the current checkout. Used by `pnpm dev:compose`, `pnpm e2e:compose` and `pnpm dev:objectstore`.
import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { join } from 'node:path';
import { COMPOSE_DIR, generatedEnv } from './coolify.ts';

function composeCall(
  overlay: string,
  args: readonly string[],
): [string, string[], SpawnSyncOptions] {
  const files = ['docker-compose.yml', overlay].flatMap((file) => [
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
export function runLocalCompose(overlay: string, args: readonly string[]): number {
  const [command, commandArgs, options] = composeCall(overlay, args);
  const { status, error } = spawnSync(command, commandArgs, { ...options, stdio: 'inherit' });
  if (error) throw error;
  return status ?? 1;
}

/** `docker compose` with its output for the caller, such as `exec` of a command in a container. */
export function captureLocalCompose(
  overlay: string,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  const [command, commandArgs, options] = composeCall(overlay, args);
  const { status, stdout, stderr, error } = spawnSync(command, commandArgs, {
    ...options,
    encoding: 'utf8',
  });
  if (error) throw error;
  return { status: status ?? 1, stdout, stderr };
}
