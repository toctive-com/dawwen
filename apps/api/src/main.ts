// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { parseEnv } from '@dawwen/core';
import { createDatabase } from '@dawwen/db';
import { createLogger, logCrashes, startTelemetry } from '@dawwen/observability';
import { createApp } from './app.js';
import { authOptionsOf } from './auth/auth.options.js';
import { envSchema, oldestBuildsOf } from './env.js';

/** The main pool of the connection budget in 02-architecture §8.1.1. Sign-in has its own. */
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
const app = await createApp({
  log,
  auth: await authOptionsOf(env, log),
  database,
  oldestBuilds: oldestBuildsOf(env),
});
app.getHttpAdapter().getInstance().addHook('onClose', stopTelemetry);
await app.listen(env.PORT, env.HOST);
