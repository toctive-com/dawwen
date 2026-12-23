// SPDX-License-Identifier: AGPL-3.0-only
// Runs `docker compose` on the local stack: docker-compose.yml with compose.dev.yml on top, the public values of
// .env.example and the variables made from files of the repository (the PowerSync settings), so the containers always
// get the settings of the current checkout. Arguments go to `docker compose`: `pnpm dev:compose logs powersync`.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { COMPOSE_DIR, generatedEnv } from './coolify.ts';

const files = ['docker-compose.yml', 'compose.dev.yml'].flatMap((file) => [
  '--file',
  join(COMPOSE_DIR, file),
]);
// Variables of the environment win over --env-file, so the generated ones replace the placeholders of .env.example.
const { status, error } = spawnSync(
  'docker',
  ['compose', '--env-file', join(COMPOSE_DIR, '.env.example'), ...files, ...process.argv.slice(2)],
  { stdio: 'inherit', env: { ...process.env, ...generatedEnv() } },
);
if (error) throw error;
process.exitCode = status ?? 1;
