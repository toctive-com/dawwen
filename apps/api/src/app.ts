// SPDX-License-Identifier: AGPL-3.0-only
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';

/** Creates the configured app without listening, for the server, the OpenAPI export and tests. */
export async function createApp({ logger = true } = {}): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    abortOnError: false,
    ...(logger ? {} : { logger: false as const }),
  });
  // Probes stay unversioned; everything else is served under /v1.
  app.setGlobalPrefix('v1', { exclude: ['healthz'] });
  app.enableShutdownHooks();
  return app;
}
