// SPDX-License-Identifier: AGPL-3.0-only
// What `scheduler.tick` reads and writes of `scheduled_runs` (02-architecture §7.2). The job is tested in apps/worker.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createDatabase, type Database } from './database.js';
import { migrate } from './migrate.js';
import { advanceRun, dueRunTenants, takeDueRuns } from './scheduled-runs.js';

const [A, B] = [testId(1), testId(2)];
const [USER_A, USER_B] = [testId(3), testId(4)];
const NOW = new Date('2027-01-05T08:00:00Z');
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
let ops: Database;

async function run(
  tenant: string,
  user: string,
  next: Date | null,
  kind: 'nudge' | 'reminder' = 'nudge',
): Promise<string> {
  const id = crypto.randomUUID();
  await owner.query(
    `INSERT INTO scheduled_runs (id, tenant_id, user_id, rule_id, kind, next_run_at, payload)
      VALUES ($1, $2, $3, gen_random_uuid(), $4, $5, '{"kind": "deadline_risk"}')`,
    [id, tenant, user, kind, next],
  );
  return id;
}

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 3, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 2, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [A, B]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'a@example.com', 'a', 'ar', 'Africa/Cairo', 'owner'),
        ($3, $4, 'b@example.com', 'b', 'ar', 'Africa/Cairo', 'owner')`,
    [USER_A, A, USER_B, B],
  );
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);
beforeEach(async () => {
  await owner.query('TRUNCATE scheduled_runs');
});

describe('dueRunTenants', () => {
  test('lists the tenants with runs due, the one waiting longest first', async () => {
    await run(A, USER_A, minutes(-1));
    await run(B, USER_B, minutes(-30));
    await run(A, USER_A, minutes(5));
    expect(await dueRunTenants(ops, NOW, ['nudge'])).toEqual([B, A]);
  });

  test('leaves out runs of other kinds, runs not due and runs with nothing to run', async () => {
    await run(A, USER_A, minutes(-5), 'reminder');
    await run(B, USER_B, minutes(1));
    await run(B, USER_B, null);
    expect(await dueRunTenants(ops, NOW, ['nudge'])).toEqual([]);
    expect(await dueRunTenants(ops, NOW, [])).toEqual([]);
    expect(await dueRunTenants(ops, NOW, ['nudge', 'reminder'])).toEqual([A]);
  });

  test('the application role sees only its own tenant', async () => {
    await run(A, USER_A, minutes(-1));
    await run(B, USER_B, minutes(-1));
    const seen = await app.withTenant({ tenantId: A }, (tx) =>
      tx.execute<{ tenant_id: string }>('SELECT DISTINCT tenant_id FROM scheduled_runs'),
    );
    expect(seen.rows).toEqual([{ tenant_id: A }]);
  });
});

describe('takeDueRuns', () => {
  test('takes the due runs of the tenant, the oldest first, up to the limit', async () => {
    const late = await run(A, USER_A, minutes(-20));
    const early = await run(A, USER_A, minutes(-2));
    await run(A, USER_A, minutes(-1));
    await run(B, USER_B, minutes(-60));
    const taken = await app.withTenant({ tenantId: A }, (tx) =>
      takeDueRuns(tx, { now: NOW, kinds: ['nudge'], limit: 2 }),
    );
    expect(taken.map(({ id }) => id)).toEqual([late, early]);
    expect(taken[0]).toMatchObject({
      tenantId: A,
      userId: USER_A,
      kind: 'nudge',
      nextRunAt: minutes(-20),
      lastRunAt: null,
      payload: { kind: 'deadline_risk' },
      lockVersion: 0,
    });
  });

  test('skips runs that another tick holds', async () => {
    const held = await run(A, USER_A, minutes(-2));
    const free = await run(A, USER_A, minutes(-1));
    // The other tick, holding its row in an open transaction.
    await owner.query('BEGIN');
    try {
      await owner.query('SELECT 1 FROM scheduled_runs WHERE id = $1 FOR UPDATE', [held]);
      const taken = await app.withTenant({ tenantId: A }, (tx) =>
        takeDueRuns(tx, { now: NOW, kinds: ['nudge'], limit: 10 }),
      );
      expect(taken.map(({ id }) => id)).toEqual([free]);
    } finally {
      await owner.query('ROLLBACK');
    }
  });
});

describe('advanceRun', () => {
  test('moves the run, notes when it ran and raises its version', async () => {
    const id = await run(A, USER_A, minutes(-1));
    await app.withTenant({ tenantId: A }, async (tx) => {
      const [taken] = await takeDueRuns(tx, { now: NOW, kinds: ['nudge'], limit: 1 });
      expect(await advanceRun(tx, taken!, { next: minutes(59), ranAt: minutes(-1) })).toBe(true);
    });
    const { rows } = await owner.query(
      'SELECT next_run_at, last_run_at, lock_version FROM scheduled_runs WHERE id = $1',
      [id],
    );
    expect(rows).toEqual([{ next_run_at: minutes(59), last_run_at: minutes(-1), lock_version: 1 }]);
  });

  test('a skipped run keeps its last run; NULL leaves nothing to run', async () => {
    const id = await run(A, USER_A, minutes(-1));
    await app.withTenant({ tenantId: A }, (tx) =>
      advanceRun(tx, { id, lockVersion: 0 }, { next: null, ranAt: null }),
    );
    const { rows } = await owner.query(
      'SELECT next_run_at, last_run_at FROM scheduled_runs WHERE id = $1',
      [id],
    );
    expect(rows).toEqual([{ next_run_at: null, last_run_at: null }]);
  });

  test('does not move a run whose version changed since it was read', async () => {
    const id = await run(A, USER_A, minutes(-1));
    await owner.query('UPDATE scheduled_runs SET lock_version = 3 WHERE id = $1', [id]);
    const moved = await app.withTenant({ tenantId: A }, (tx) =>
      advanceRun(tx, { id, lockVersion: 0 }, { next: minutes(60), ranAt: minutes(-1) }),
    );
    expect(moved).toBe(false);
  });
});
