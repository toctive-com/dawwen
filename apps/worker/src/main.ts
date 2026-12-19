// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { parseEnv } from '@dawwen/core';
import { NestFactory } from '@nestjs/core';
import { envSchema } from './env.js';
import { WorkerModule } from './worker.module.js';

const env = parseEnv(envSchema, process.env);
const worker = await NestFactory.createApplicationContext(WorkerModule.forRoot(env));
worker.enableShutdownHooks();
