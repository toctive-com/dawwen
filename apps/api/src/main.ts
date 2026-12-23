// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { parseEnv } from '@dawwen/core';
import { createLogger, logCrashes, startTelemetry } from '@dawwen/observability';
import { createDatabase } from '@dawwen/db';
import { createApp } from './app.js';
import { envSchema, oldestBuildsOf } from './env.js';

/** The main pool of the connection budget in 02-architecture §8.1.1. */
const CONNECTIONS = 12;

const env = parseEnv(envSchema, process.env);
const log = createLogger({ service: 'api', level: env.LOG_LEVEL });
logCrashes(log);
const stopTelemetry = startTelemetry({
  service: 'api',
  environment: env.ENVIRONMENT,
  endpoint: env.OTLP_ENDPOINT,
});
const database = createDatabase(env.DATABASE_URL, {
  max: CONNECTIONS,
  onError: (error) => log.warn('Idle database connection failed', { error }),
});
// Sign-in (T0.4-04) adds the session resolver. Until then every route that needs a session answers 401.
const app = await createApp({ log, database, oldestBuilds: oldestBuildsOf(env) });
const server = app.getHttpAdapter().getInstance();
server.addHook('onClose', () => database.close());
server.addHook('onClose', stopTelemetry);
await app.listen(env.PORT, env.HOST);
