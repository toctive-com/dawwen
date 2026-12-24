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
  stop(): Promise<void>;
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

  return {
    async createDatabase() {
      const name = `test_${randomUUID().replaceAll('-', '')}`;
      await run(
        urlOf('postgres'),
        `CREATE DATABASE ${name} TEMPLATE ${TEMPLATE} OWNER dawwen_owner`,
      );
      return {
        ownerUrl: urlOf(name, 'dawwen_owner'),
        appUrl: urlOf(name, 'dawwen_app'),
        authUrl: urlOf(name, 'dawwen_auth'),
        opsUrl: urlOf(name, 'dawwen_ops'),
        replicationUrl: urlOf(name, 'powersync_repl'),
        reportingUrl: urlOf(name, 'dawwen_reporting'),
      };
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
