// SPDX-License-Identifier: AGPL-3.0-only
// Runs `docker compose` on a stack of this computer: docker-compose.yml with an overlay on top, the public values of
// .env.example and the variables made from files of the repository (the PowerSync settings), so the containers always
// get the settings of the current checkout. Used by `pnpm dev:compose` and `pnpm e2e:compose`.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { COMPOSE_DIR, generatedEnv } from './coolify.ts';

/** Returns the exit code of `docker compose`. */
export function runLocalCompose(overlay: string, args: readonly string[]): number {
  const files = ['docker-compose.yml', overlay].flatMap((file) => [
    '--file',
    join(COMPOSE_DIR, file),
  ]);
  // Variables of the environment win over --env-file, so the generated ones replace the placeholders of .env.example.
  const { status, error } = spawnSync(
    'docker',
    ['compose', '--env-file', join(COMPOSE_DIR, '.env.example'), ...files, ...args],
    { stdio: 'inherit', env: { ...process.env, ...generatedEnv() } },
  );
  if (error) throw error;
  return status ?? 1;
}
