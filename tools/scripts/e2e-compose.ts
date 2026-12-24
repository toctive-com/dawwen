// SPDX-License-Identifier: AGPL-3.0-only
// `docker compose` on the stack of the browser tests, compose.e2e.yml (docs/dev-setup.md, "End-to-end tests").
// Arguments go to `docker compose`: `pnpm e2e:compose logs api`.
import { runLocalCompose } from './local-compose.ts';

process.exitCode = runLocalCompose('compose.e2e.yml', process.argv.slice(2));
