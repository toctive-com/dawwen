// SPDX-License-Identifier: AGPL-3.0-only
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate as migrateTables } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { grantAccess } from './access.js';
import { createReports, dropReports } from './reporting.js';

const MIGRATIONS = resolve(import.meta.dirname, '../migrations');
/** Any fixed number: two migrations at the same time wait for each other. */
const LOCK = 4_157_001;

/**
 * Brings a database to the current version; safe to run again. Connect as `dawwen_owner`: the API and the worker use
 * roles that cannot change the schema (02-architecture §9.2).
 */
export async function migrate(connectionString: string): Promise<void> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK]);
    // The views of dashboards would stop migrations from changing the columns they read.
    await dropReports(client);
    await migrateTables(drizzle(client), { migrationsFolder: MIGRATIONS });
    await migrateJobQueue(connectionString);
    await client.query(`
      GRANT USAGE ON SCHEMA pgboss TO dawwen_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO dawwen_app;
      GRANT USAGE ON ALL SEQUENCES IN SCHEMA pgboss TO dawwen_app;
    `);
    await grantAccess(client);
    await createReports(client);
  } finally {
    // Closing the session also releases the lock.
    await client.end();
  }
}

async function migrateJobQueue(connectionString: string): Promise<void> {
  const boss = new PgBoss({ connectionString, supervise: false, schedule: false });
  // Without a listener, a lost connection would end the process with an unhandled error event.
  let failure: Error | undefined;
  boss.on('error', (error: Error) => {
    failure ??= error;
  });
  await boss.start();
  await boss.stop({ graceful: false });
  if (failure) throw failure;
}
