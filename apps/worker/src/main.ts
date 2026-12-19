// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { parseEnv } from '@dawwen/core';
import { createLogger, nestLogger, startTracing } from '@dawwen/observability';
import { NestFactory } from '@nestjs/core';
import { envSchema } from './env.js';
import { WorkerModule } from './worker.module.js';

const env = parseEnv(envSchema, process.env);
const log = createLogger({ service: 'worker', level: env.LOG_LEVEL });
const stopTracing = startTracing({
  service: 'worker',
  environment: env.ENVIRONMENT,
  endpoint: env.OTLP_ENDPOINT,
});
const worker = await NestFactory.createApplicationContext(
  WorkerModule.forRoot(env, log, stopTracing),
  { logger: nestLogger(log) },
);
worker.enableShutdownHooks();
