// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { parseEnv } from '@dawwen/core';
import { createLogger, logCrashes, startTelemetry } from '@dawwen/observability';
import { createApp } from './app.js';
import { authOptionsOf } from './auth/auth.options.js';
import { envSchema } from './env.js';

const env = parseEnv(envSchema, process.env);
const log = createLogger({ service: 'api', level: env.LOG_LEVEL });
logCrashes(log);
const stopTelemetry = startTelemetry({
  service: 'api',
  environment: env.ENVIRONMENT,
  endpoint: env.OTLP_ENDPOINT,
});
const app = await createApp(log, await authOptionsOf(env, log));
app.getHttpAdapter().getInstance().addHook('onClose', stopTelemetry);
await app.listen(env.PORT, env.HOST);
