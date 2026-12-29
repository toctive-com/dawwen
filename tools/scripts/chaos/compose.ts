// SPDX-License-Identifier: AGPL-3.0-only
// `docker compose` on the stack of the chaos scripts, compose.chaos.yml (docs/qa/chaos.md): `pnpm chaos:compose logs api`.
import {
  assertEphemeral,
  CHAOS_OVERLAYS,
  chaosCompose,
  contextEndpoint,
  localDocker,
} from './stack.ts';
import { runLocalCompose } from '../local-compose.ts';

assertEphemeral(process.env, contextEndpoint(localDocker));
process.exitCode = runLocalCompose(CHAOS_OVERLAYS, chaosCompose(process.argv.slice(2)));
