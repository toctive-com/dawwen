// SPDX-License-Identifier: AGPL-3.0-only
// Needs Docker. A separate entry point, so unit tests do not load Testcontainers.
import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';

/** The image of the production database: Postgres 17 with pgvector. */
const IMAGE = 'pgvector/pgvector:pg17';
const TEMPLATE = 'dawwen_template';

export interface TestPostgres extends AsyncDisposable {
  /** Creates an empty database with the product's extensions and returns its connection string. */
  createDatabase(): Promise<string>;
  stop(): Promise<void>;
}

/** Starts a throwaway Postgres server. Share one per test file, with a database per test. */
export async function startPostgres(): Promise<TestPostgres> {
  const container = await new PostgreSqlContainer(IMAGE).withDatabase('postgres').start();
  const urlOf = (database: string) => {
    const url = new URL(container.getConnectionUri());
    url.pathname = `/${database}`;
    return url.toString();
  };
  const stop = async () => {
    await container.stop();
  };

  try {
    await run(urlOf('postgres'), `CREATE DATABASE ${TEMPLATE}`);
    await run(urlOf(TEMPLATE), 'CREATE EXTENSION vector; CREATE EXTENSION pg_trgm');
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    async createDatabase() {
      const name = `test_${randomUUID().replaceAll('-', '')}`;
      await run(urlOf('postgres'), `CREATE DATABASE ${name} TEMPLATE ${TEMPLATE}`);
      return urlOf(name);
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
