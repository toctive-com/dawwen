// SPDX-License-Identifier: AGPL-3.0-only
// Entry of the one-shot `migrate` service (02-architecture §8.1): brings the database to the version of this image
// before `api` and `worker` start, which wait for it to exit successfully. The only process that connects as
// `dawwen_owner` (§9.2).
import { seedCatalog } from '@dawwen/ai';
import { parseEnv } from '@dawwen/core';
import { migrate } from '@dawwen/db';
import { createLogger, logCrashes } from '@dawwen/observability';
import { migrateEnvSchema } from './env.js';

const env = parseEnv(migrateEnvSchema, process.env);
const log = createLogger({ service: 'migrate', level: env.LOG_LEVEL });
logCrashes(log);
await migrate(env.DATABASE_URL);
await seedCatalog(env.DATABASE_URL);
log.info('The database is up to date');
