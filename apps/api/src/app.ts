// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { createAuthDatabase, createDatabase } from '@dawwen/db';
import { createMemoryMailer } from '@dawwen/notify';
import { type Logger, nestLogger, observeRequests } from '@dawwen/observability';
import type { Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule, type AppOptions } from './app.module.js';
import type { AuthOptions } from './auth/auth.options.js';
import type { AppJobs } from './database/jobs.module.js';
import { generateSigningKeys, createTokenKeys } from './auth/keys.js';
import { corsOf } from './cors.js';
import { ProblemFilter, refuseBadAddress } from './problem/problem.filter.js';

/** Pools that connect only when a request needs them, which the OpenAPI export never does. */
const OFFLINE_URL = 'postgres://offline@localhost:1/offline';
const OFFLINE_POOL = { max: 1, onError: () => undefined };

/**
 * For the OpenAPI export and tests that send no job: a command whose effects send one fails, so a missing wiring is
 * never silent.
 */
const NO_JOBS: AppJobs = {
  send: () => Promise.reject(new Error('This app has no job queue: pass jobs to createApp')),
  stop: () => Promise.resolve(),
};

/** For the OpenAPI export and tests: a key of its own, and mails that go nowhere. */
async function offlineAuth(): Promise<AuthOptions> {
  return {
    keys: await createTokenKeys(await generateSigningKeys()),
    mailer: createMemoryMailer(),
    clock: () => new Date(),
    db: createAuthDatabase(OFFLINE_URL, OFFLINE_POOL),
    webOrigin: 'http://localhost:8081',
    hashKey: randomBytes(32),
  };
}

export interface CreateAppOptions extends Partial<AppOptions> {
  log?: Logger | undefined;
  /** Routes that only tests have. */
  testControllers?: Type[];
  /** Sees every route that Fastify registers, also those outside Nest's controllers: for the cross-tenant suite. */
  onRoute?: (route: { method: string; url: string }) => void;
}

/**
 * Creates the configured app without listening, for the server, the OpenAPI export and tests. What is not given works
 * offline: its own signing key, mails that go nowhere, databases that are never reached, no job queue, and every build may
 * sync.
 */
export async function createApp({
  log,
  testControllers = [],
  onRoute,
  ...given
}: CreateAppOptions = {}): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({ frameworkErrors: refuseBadAddress });
  if (onRoute) {
    adapter.getInstance().addHook('onRoute', ({ method, url }) => {
      for (const one of [method].flat()) onRoute({ method: one, url });
    });
  }
  const options: AppOptions = {
    auth: given.auth ?? (await offlineAuth()),
    database: given.database ?? createDatabase(OFFLINE_URL, OFFLINE_POOL),
    jobs: given.jobs ?? NO_JOBS,
    oldestBuilds: given.oldestBuilds ?? {},
    commands: given.commands,
    ai: given.ai,
    search: given.search,
    speech: given.speech,
  };
  const module = AppModule.forRoot(options, testControllers);
  const app = await NestFactory.create<NestFastifyApplication>(module, adapter, {
    abortOnError: false,
    logger: log ? nestLogger(log) : false,
  });
  if (log) observeRequests(app.getHttpAdapter().getInstance(), log);
  app.useGlobalFilters(new ProblemFilter(log));
  app.enableCors({ delegator: corsOf(options.auth.webOrigin) });
  // Probes and the public keys stay unversioned; everything else is served under /v1.
  app.setGlobalPrefix('v1', { exclude: ['healthz', '.well-known/jwks.json'] });
  app.enableShutdownHooks();
  return app;
}
