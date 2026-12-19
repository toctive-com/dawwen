// SPDX-License-Identifier: AGPL-3.0-only
import pg from 'pg';
import { PgBoss } from 'pg-boss';

/**
 * Brings a database to the current version; safe to run again. Connect as `dawwen_owner`: the API and the worker use
 * `dawwen_app`, which cannot change the schema (02-architecture §9.2). The product's tables follow with F0.4.
 */
export async function migrate(connectionString: string): Promise<void> {
  const boss = new PgBoss({ connectionString, supervise: false, schedule: false });
  // Without a listener, a lost connection would end the process with an unhandled error event.
  let failure: Error | undefined;
  boss.on('error', (error: Error) => {
    failure ??= error;
  });
  await boss.start();
  await boss.stop({ graceful: false });
  if (failure) throw failure;

  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(`
      GRANT USAGE ON SCHEMA pgboss TO dawwen_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO dawwen_app;
      GRANT USAGE ON ALL SEQUENCES IN SCHEMA pgboss TO dawwen_app;
    `);
  } finally {
    await client.end();
  }
}
