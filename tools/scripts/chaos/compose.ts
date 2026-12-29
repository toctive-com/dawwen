// SPDX-License-Identifier: AGPL-3.0-only
// `docker compose` on the stack of the chaos scripts, compose.chaos.yml (docs/chaos.md): `pnpm chaos:compose logs api`.
import { CHAOS_OVERLAYS } from './stack.ts';
import { runLocalCompose } from '../local-compose.ts';

process.exitCode = runLocalCompose(CHAOS_OVERLAYS, process.argv.slice(2));
