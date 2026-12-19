// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { z } from 'zod';
import { envSchema } from './env.js';
import { WorkerModule } from './worker.module.js';

const env = envSchema.safeParse(process.env);
if (env.success) {
  const worker = await NestFactory.createApplicationContext(WorkerModule.forRoot(env.data));
  worker.enableShutdownHooks();
} else {
  console.error(`Invalid environment:\n${z.prettifyError(env.error)}`);
  process.exitCode = 1;
}
