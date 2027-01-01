// SPDX-License-Identifier: AGPL-3.0-only
// For integration tests of the API: a migrated database with two tenants, and the API on top of it. Needs Docker.
import { randomBytes } from 'node:crypto';
import { type AnyCommand, deterministicId, type OldestBuilds } from '@dawwen/core';
import {
  type AuthDatabase,
  createAuthDatabase,
  createDatabase,
  createJobSender,
  migrate,
  schema,
} from '@dawwen/db';
import { createMemoryMailer, type MemoryMailer } from '@dawwen/notify';
import { FakeClock, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import type { Type } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { AiOptions } from '../../ai-config/ai-config.module.js';
import { createApp } from '../../app.js';
import type { SearchOptions } from '../../search/search.service.js';
import type { SpeechOptions } from '../../speech/speech.service.js';
import type { Logger } from '@dawwen/observability';
import type { AuthOptions } from '../auth.options.js';
import { createTokenKeys, generateSigningKeys, type TokenKeys } from '../keys.js';

export const WEB_ORIGIN = 'https://dawwen.example.com';

/** Two tenants with one owner each. Their emails differ, except where a test adds a user. */
export const A = { tenant: testId(101), user: testId(102), email: 'owner-a@example.com' };
export const B = { tenant: testId(201), user: testId(202), email: 'owner-b@example.com' };

export interface AuthStack {
  app: NestFastifyApplication;
  /** Reads and writes everything, for setting up and checking. */
  owner: NodePgDatabase;
  clock: FakeClock;
  mailer: MemoryMailer;
  keys: TokenKeys;
  /** Runs `work` as the sign-in role in one tenant, like the API does. */
  db: AuthDatabase;
  /** The key of the hashes and invites of `app`. */
  hashKey: Uint8Array;
  /** Every route that Fastify registered for `app`, as `METHOD /path`, HEAD and OPTIONS left out. */
  served: string[];
  /** Another app on the same database, clock, mailer and keys, such as with another sign-up mode. Closed with the stack. */
  appWith(options: Partial<AuthOptions>): Promise<NestFastifyApplication>;
  close(): Promise<void>;
}

export interface StackApp {
  /** Routes that only tests have, such as one behind `@StepUp`. */
  testControllers?: Type[];
  oldestBuilds?: OldestBuilds;
  /** The commands that uploads may run, such as test commands beside those of the product. */
  commands?: readonly AnyCommand[];
  /** The environment layer and eval scores of the AI settings. */
  ai?: AiOptions;
  /** The time limit of keyword search. */
  search?: SearchOptions;
  /** The master key and the fetch of the speech providers. */
  speech?: SpeechOptions;
  /** Where the app writes its log lines, such as to check that a secret is never among them. */
  log?: Logger;
}

export async function startAuthStack(
  options: Partial<AuthOptions> = {},
  { testControllers = [], oldestBuilds = {}, commands, ai, search, speech, log }: StackApp = {},
): Promise<AuthStack> {
  const postgres: TestPostgres = await startPostgres();
  const { ownerUrl, appUrl, authUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  const owner = drizzle(ownerUrl);
  // Stopping the container can end a connection the pool is still closing (57P01); without a listener the pool
  // throws that as an unhandled error and fails a run whose tests all passed.
  owner.$client.on('error', () => undefined);
  for (const { tenant, user, email } of [A, B]) {
    await owner.insert(schema.tenants).values({ id: tenant, name: 'x' });
    await addUser(owner, tenant, user, email);
  }
  const clock = new FakeClock('2026-12-23T10:00:00Z');
  const mailer = createMemoryMailer();
  const keys = await createTokenKeys(await generateSigningKeys());
  const db = createAuthDatabase(authUrl, { max: 4, onError: () => undefined });
  const hashKey = options.hashKey ?? randomBytes(32);
  const base: AuthOptions = {
    keys,
    mailer,
    clock: () => clock.now(),
    db,
    webOrigin: WEB_ORIGIN,
    hashKey,
    ...options,
  };
  const others: NestFastifyApplication[] = [];
  const served: string[] = [];
  const start = async (
    extra: Partial<AuthOptions>,
    onRoute?: (route: { method: string; url: string }) => void,
  ) => {
    const app = await createApp({
      ...(onRoute && { onRoute }),
      auth: { ...base, ...extra },
      // Its own pool for each app: an app closes its pools.
      database: createDatabase(appUrl, { max: 2, onError: () => undefined }),
      jobs: createJobSender({ connectionString: appUrl, onError: () => undefined }),
      oldestBuilds,
      commands,
      ai,
      search,
      speech,
      log,
      testControllers,
    });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    return app;
  };
  const app = await start({}, ({ method, url }) => {
    if (method !== 'HEAD' && method !== 'OPTIONS') served.push(`${method} ${url}`);
  });
  return {
    app,
    owner,
    clock,
    mailer,
    keys,
    db,
    hashKey,
    served: served.sort(),
    async appWith(extra) {
      // Its own pool, so that closing it leaves the stack's database open.
      const other = await start({
        db: createAuthDatabase(authUrl, { max: 2, onError: () => undefined }),
        ...extra,
      });
      others.push(other);
      return other;
    },
    async close() {
      for (const other of others) await other.close();
      await app.close();
      await owner.$client.end();
      await postgres.stop();
    },
  };
}

export async function addUser(
  owner: NodePgDatabase,
  tenant: string,
  user: string,
  email: string,
): Promise<void> {
  const common = { tenant_id: tenant, locale: 'en', timezone: 'Africa/Cairo' } as const;
  await owner
    .insert(schema.users)
    .values({ ...common, id: user, email, display_name: 'x', role: 'owner' });
  await owner
    .insert(schema.user_settings)
    .values({ ...common, id: deterministicId(tenant, 'user_settings', user), user_id: user });
}
