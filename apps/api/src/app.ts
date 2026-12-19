// SPDX-License-Identifier: AGPL-3.0-only
import { type Logger, nestLogger, observeRequests } from '@dawwen/observability';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { ProblemFilter } from './problem/problem.filter.js';

/** Creates the configured app without listening, for the server, the OpenAPI export and tests. */
export async function createApp(log?: Logger): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    abortOnError: false,
    logger: log ? nestLogger(log) : false,
  });
  if (log) observeRequests(app.getHttpAdapter().getInstance(), log);
  app.useGlobalFilters(new ProblemFilter(log));
  // Probes stay unversioned; everything else is served under /v1.
  app.setGlobalPrefix('v1', { exclude: ['healthz'] });
  app.enableShutdownHooks();
  return app;
}
