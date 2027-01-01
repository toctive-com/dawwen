// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { parseAiEnv } from '@dawwen/ai';
import { parseEnv } from '@dawwen/core';
import { createDatabase, createJobSender } from '@dawwen/db';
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
  onError: (error, source) =>
    source === 'after-commit'
      ? log.warn('Search index refresh after commit failed', { error })
      : log.warn('Idle database connection failed', { error }),
});
// The pg-boss pool of the API in the budget of 02 §8.1.1: the jobs themselves go through the command's transaction.
const jobs = createJobSender({
  connectionString: env.DATABASE_URL,
  onError: (error) => log.warn('Job queue error', { error }),
});
const app = await createApp({
  log,
  auth: await authOptionsOf(env, log),
  database,
  jobs,
  oldestBuilds: oldestBuildsOf(env),
  // A wrong DAWWEN_AI__… variable stops the start (03-ai §1.3).
  ai: {
    env: parseAiEnv(process.env),
    apiKey: env.OPENROUTER_API_KEY,
    fake: env.AI_FAKE,
    onError: (error) => log.warn('AI usage row not written', { error }),
  },
  speech: { keyring: env.DAWWEN_MASTER_KEY },
});
app.getHttpAdapter().getInstance().addHook('onClose', stopTelemetry);
await app.listen(env.PORT, env.HOST);
