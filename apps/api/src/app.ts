// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from 'node:crypto';
import { createAuthDatabase } from '@dawwen/db';
import { createMemoryMailer } from '@dawwen/notify';
import { type Logger, nestLogger, observeRequests } from '@dawwen/observability';
import type { Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import type { AuthOptions } from './auth/auth.options.js';
import { generateSigningKeys, createTokenKeys } from './auth/keys.js';
import { corsOf } from './cors.js';
import { ProblemFilter, refuseBadAddress } from './problem/problem.filter.js';

/** For the OpenAPI export and tests: a key of its own, and mails that go nowhere. */
async function offlineAuth(): Promise<AuthOptions> {
  return {
    keys: await createTokenKeys(await generateSigningKeys()),
    mailer: createMemoryMailer(),
    clock: () => new Date(),
    // Connects only when a request needs it, which the export never does.
    db: createAuthDatabase('postgres://offline@localhost:1/offline', {
      max: 1,
      onError: () => undefined,
    }),
    webOrigin: 'http://localhost:8081',
    hashKey: randomBytes(32),
  };
}

/**
 * Creates the configured app without listening, for the server, the OpenAPI export and tests. `testControllers` adds
 * routes that only tests have.
 */
export async function createApp(
  log?: Logger,
  auth?: AuthOptions,
  testControllers: Type[] = [],
): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({ frameworkErrors: refuseBadAddress });
  const options = auth ?? (await offlineAuth());
  const module = AppModule.forRoot(options, testControllers);
  const app = await NestFactory.create<NestFastifyApplication>(module, adapter, {
    abortOnError: false,
    logger: log ? nestLogger(log) : false,
  });
  if (log) observeRequests(app.getHttpAdapter().getInstance(), log);
  app.useGlobalFilters(new ProblemFilter(log));
  app.enableCors({ delegator: corsOf(options.webOrigin) });
  // Probes and the public keys stay unversioned; everything else is served under /v1.
  app.setGlobalPrefix('v1', { exclude: ['healthz', '.well-known/jwks.json'] });
  app.enableShutdownHooks();
  return app;
}
