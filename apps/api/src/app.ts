// SPDX-License-Identifier: AGPL-3.0-only
import { type Logger, nestLogger, observeRequests } from '@dawwen/observability';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Database } from '@dawwen/db';
import { AppModule, type AppOptions } from './app.module.js';
import { ApiError } from './problem/api-error.js';
import { ProblemFilter, refuseBadAddress } from './problem/problem.filter.js';
import { NO_SESSIONS } from './session/session.js';

/** For the OpenAPI export and for tests that need no data: a route that needs the database answers 503. */
const NO_DATABASE: Database = {
  withTenant: () => Promise.reject(new ApiError('E_UNAVAILABLE')),
  close: () => Promise.resolve(),
};

export interface CreateAppOptions extends Partial<AppOptions> {
  log?: Logger;
}

/**
 * Creates the configured app without listening, for the server, the OpenAPI export and tests. Without options, nobody is
 * signed in, there is no database and every build may sync: the server passes all of them.
 */
export async function createApp({
  log,
  database = NO_DATABASE,
  sessions = NO_SESSIONS,
  oldestBuilds = {},
}: CreateAppOptions = {}): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({ frameworkErrors: refuseBadAddress });
  const module = AppModule.forRoot({ database, sessions, oldestBuilds });
  const app = await NestFactory.create<NestFastifyApplication>(module, adapter, {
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
