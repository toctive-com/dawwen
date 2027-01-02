// SPDX-License-Identifier: AGPL-3.0-only
// Needs Docker. A separate entry point, so unit tests do not load Testcontainers.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';

/** The base of the production image (infra/postgres/image): Postgres 17 with pgvector. */
const IMAGE = 'pgvector/pgvector:pg17';
const TEMPLATE = 'dawwen_template';
/** The roles and extensions of production, with the public passwords of local development. */
const POSTGRES_DIR = resolve(import.meta.dirname, '../../../../infra/postgres');
const INIT = [join(POSTGRES_DIR, 'image/roles.sql'), join(POSTGRES_DIR, 'dev-init.sql')];

export interface TestDatabase {
  /** For migrations. */
  ownerUrl: string;
  /** For application code: cannot change the schema. */
  appUrl: string;
  /** For the sign-in module. */
  authUrl: string;
  /** For retention and deletion jobs. */
  opsUrl: string;
  /** For PowerSync: reads what devices receive. */
  replicationUrl: string;
  /** For dashboards: reads only the views of the schema `reporting`. */
  reportingUrl: string;
}

export interface TestPostgres extends AsyncDisposable {
  /** Creates an empty database with the product's roles and extensions. */
  createDatabase(): Promise<TestDatabase>;
  /**
   * Prepares a database once, for example migrates it, and returns a source of copies of it. A copy is a file copy on the
   * server and takes a fraction of the time of the preparation: a test that needs a fresh migrated database takes a copy
   * instead of migrating one, which on a busy CI runner takes most of a test's timeout.
   */
  createTemplate(prepare: (database: TestDatabase) => Promise<void>): Promise<TestTemplate>;
  stop(): Promise<void>;
}

export interface TestTemplate {
  /** Creates a database with the contents of the template as it was prepared. */
  createDatabase(): Promise<TestDatabase>;
}

/** Starts a throwaway Postgres server. Share one per test file, with a database per test. */
export async function startPostgres(): Promise<TestPostgres> {
  const container = await new PostgreSqlContainer(IMAGE).withDatabase('postgres').start();
  const urlOf = (
    database: string,
    role?: `dawwen_${'owner' | 'app' | 'auth' | 'ops' | 'reporting'}` | 'powersync_repl',
  ) => {
    const url = new URL(container.getConnectionUri());
    url.pathname = `/${database}`;
    if (role) url.username = url.password = role;
    return url.toString();
  };
  const stop = async () => {
    await container.stop();
  };

  try {
    await run(urlOf('postgres'), `CREATE DATABASE ${TEMPLATE}`);
    for (const file of INIT) await run(urlOf(TEMPLATE), await readFile(file, 'utf8'));
  } catch (error) {
    await stop();
    throw error;
  }

  const copy = async (template: string): Promise<TestDatabase> => {
    const name = `test_${randomUUID().replaceAll('-', '')}`;
    await run(urlOf('postgres'), `CREATE DATABASE ${name} TEMPLATE ${template} OWNER dawwen_owner`);
    return {
      ownerUrl: urlOf(name, 'dawwen_owner'),
      appUrl: urlOf(name, 'dawwen_app'),
      authUrl: urlOf(name, 'dawwen_auth'),
      opsUrl: urlOf(name, 'dawwen_ops'),
      replicationUrl: urlOf(name, 'powersync_repl'),
      reportingUrl: urlOf(name, 'dawwen_reporting'),
    };
  };

  return {
    createDatabase: () => copy(TEMPLATE),
    async createTemplate(prepare) {
      const database = await copy(TEMPLATE);
      await prepare(database);
      const name = new URL(database.ownerUrl).pathname.slice(1);
      // A database is copied only while nobody is connected to it: end what the preparation left open, and let nobody
      // connect again, so a copy never fails because a test still holds the template.
      await run(
        urlOf('postgres'),
        `ALTER DATABASE ${name} ALLOW_CONNECTIONS false;
         SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${name}';`,
      );
      return { createDatabase: () => copy(name) };
    },
    stop,
    [Symbol.asyncDispose]: stop,
  };
}

async function run(connectionString: string, sql: string): Promise<void> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
