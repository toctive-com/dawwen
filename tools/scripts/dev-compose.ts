// SPDX-License-Identifier: AGPL-3.0-only
// `docker compose` on the development stack, compose.dev.yml. Arguments go to `docker compose`:
// `pnpm dev:compose logs powersync`.
import { runLocalCompose } from './local-compose.ts';

process.exitCode = runLocalCompose('compose.dev.yml', process.argv.slice(2));
