// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabase, createRepo, type Database, migrate, refreshItemSearch } from '@dawwen/db';
import { createLogger, measure } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { EXPIRE_SECONDS, LIMITS, SEARCH_SWEEP, SearchSweep } from './search-sweep.js';

const [A, B] = [testId(1), testId(2)];
/** Tenants with marks only, for the share of a run among many. */
const OTHERS = [testId(31), testId(32), testId(33), testId(34)];
/** The owner and the workspace of each tenant. */
const userOf = (tenant: string) => (tenant === A ? testId(11) : testId(12));
const workspaceOf = (tenant: string) => (tenant === A ? testId(21) : testId(22));

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});
let postgres: TestPostgres;
let owner: pg.Client;
let ownerUrl: string;
let app: Database;
let ops: Database;
let next = 1000;

const inTenant = <T>(tenant: string, work: (repo: ReturnType<typeof createRepo>) => Promise<T>) =>
  app.withTenant({ tenantId: tenant, userId: userOf(tenant) }, (tx) =>
    work(createRepo(tx, tenant, { kind: 'user', user_id: userOf(tenant) })),
  );

/**
 * Items whose index is behind, as after a rename past the cap of a commit in a tenant that then went quiet: written
 * through the Repo, then given a new title behind its back and marked `minutes` ago.
 */
async function staleItems(tenant: string, count: number, word: string, minutes: number) {
  const ids = Array.from({ length: count }, () => testId(next++));
  await inTenant(tenant, async (repo) => {
    for (const id of ids) {
      await repo.insert('items', {
        id,
        workspace_id: workspaceOf(tenant),
        type: 'note',
        title: 'old title',
        body: '',
        sort_key: 'a0',
      });
    }
  });
  await owner.query(`UPDATE items SET title = $2 WHERE id = ANY($1)`, [ids, word]);
  await owner.query(
    `INSERT INTO search_dirty (tenant_id, item_id, created_at)
      SELECT $1, id, now() - make_interval(mins => $3) FROM unnest($2::uuid[]) AS id`,
    [tenant, ids, minutes],
  );
  return ids;
}

/** Whether the index of each item has `word`. */
const indexed = async (ids: string[], word: string) =>
  (
    await owner.query<{ found: boolean }>(
      `SELECT position($2 IN search_norm::text) > 0 AS found FROM items WHERE id = ANY($1) ORDER BY id`,
      [ids, `'${word}'`],
    )
  ).rows.map((row) => row.found);
const marks = async (tenant: string) =>
  (
    await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM search_dirty WHERE tenant_id = $1`,
      [tenant],
    )
  ).rows[0]?.n;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  ownerUrl = urls.ownerUrl;
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 3, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 2, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [A, B]);
  await owner.query(
    `INSERT INTO tenants (id, name) SELECT id, 'other' FROM unnest($1::uuid[]) AS id`,
    [OTHERS],
  );
  for (const tenant of [A, B]) {
    await owner.query(
      `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
        VALUES ($1, $2, $3, 'x', 'ar', 'Africa/Cairo', 'owner')`,
      [userOf(tenant), tenant, `${tenant}@example.com`],
    );
    await inTenant(tenant, (repo) =>
      repo.insert('workspaces', {
        id: workspaceOf(tenant),
        name: 'المحل',
        kind: 'business',
        color: 'blue',
        icon: 'store',
        sort_key: 'a0',
      }),
    );
  }
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);
beforeEach(() => {
  output = '';
});
afterEach(async () => {
  // Each test starts without marks, and with no tenant served before.
  await owner.query(`DELETE FROM search_sweeps`);
  await owner.query(`DELETE FROM search_dirty`);
  vi.restoreAllMocks();
});

test('runs every minute, one at a time with at most one waiting, with retries and a dead letter', async () => {
  const boss = { createQueue: vi.fn(), updateQueue: vi.fn(), work: vi.fn(), schedule: vi.fn() };
  const sweep = new SearchSweep(boss as unknown as PgBoss, app, ops, log);
  await sweep.onApplicationBootstrap();
  expect(boss.createQueue).toHaveBeenCalledWith(SEARCH_SWEEP, { policy: 'stately' });
  expect(boss.updateQueue).toHaveBeenCalledWith(
    SEARCH_SWEEP,
    expect.objectContaining({ retryLimit: 2, deadLetter: 'dead_letters', expireInSeconds: 300 }),
  );
  expect(boss.work).toHaveBeenCalledWith(SEARCH_SWEEP, expect.any(Function));
  expect(boss.schedule).toHaveBeenCalledWith(SEARCH_SWEEP, '* * * * *', null, {
    tz: 'Africa/Cairo',
  });
  // A run ends by its budget, between items, before pg-boss would expire it.
  expect(LIMITS.budgetMs).toBeLessThan(EXPIRE_SECONDS * 1000);
  expect(LIMITS.perTenant).toBeLessThanOrEqual(LIMITS.perRun);
  expect(LIMITS.minShare).toBeLessThanOrEqual(LIMITS.perTenant);

  // The job hands pg-boss's signal to the run, which stops once it aborts.
  const run = vi.spyOn(sweep, 'run');
  const handler = boss.work.mock.calls[0]?.[1] as (jobs: unknown[]) => Promise<void>;
  const signal = AbortSignal.abort();
  await handler([{ id: 'job', name: SEARCH_SWEEP, data: null, signal }]);
  expect(run).toHaveBeenCalledWith(signal);
});

test('[T3.5-01] rewrites the index of an idle tenant and reports the backlog that is left', async () => {
  const gauge = vi.spyOn(measure, 'searchBacklog');
  const ids = await staleItems(A, 3, 'zebra', 5);
  expect(await indexed(ids, 'zebra')).toEqual([false, false, false]);

  const result = await new SearchSweep({} as PgBoss, app, ops, log).run();

  expect(result).toEqual({ count: 3, failed: 0 });
  expect(await indexed(ids, 'zebra')).toEqual([true, true, true]);
  expect(await marks(A)).toBe(0);
  expect(gauge).toHaveBeenCalledWith({ marks: 0, oldest_seconds: 0 });
  expect(output).toContain('"msg":"Search index swept"');
  expect(output).not.toContain('zebra');
});

test('[T3.5-01] serves the tenant that waits longest first, within the limits, and never mixes tenants', async () => {
  const gauge = vi.spyOn(measure, 'searchBacklog');
  const older = await staleItems(B, 2, 'giraffe', 30);
  const newer = await staleItems(A, 5, 'lion', 10);
  const sweep = new SearchSweep({} as PgBoss, app, ops, log, {
    perTenant: 3,
    perRun: 4,
    minShare: 1,
  });

  // B waits longest: both of its items, then 2 of A's within the room of the run.
  expect(await sweep.run()).toEqual({ count: 4, failed: 0 });
  expect(await indexed(older, 'giraffe')).toEqual([true, true]);
  expect((await indexed(newer, 'lion')).filter(Boolean)).toHaveLength(2);
  // Each tenant's items have only their own words.
  expect(await indexed(older, 'lion')).toEqual([false, false]);
  expect([await marks(A), await marks(B)]).toEqual([3, 0]);
  const left = gauge.mock.calls.at(-1)?.[0];
  expect(left?.marks).toBe(3);
  expect(left?.oldest_seconds).toBeGreaterThanOrEqual(599);

  // The next run takes on the rest, the per-tenant limit first.
  expect(await sweep.run()).toEqual({ count: 3, failed: 0 });
  expect(await indexed(newer, 'lion')).toEqual([true, true, true, true, true]);
  expect(await marks(A)).toBe(0);
});

test('a tenant that fails does not stop the others, and the run then fails to be tried again', async () => {
  const broken = await staleItems(A, 1, 'tiger', 20);
  const fine = await staleItems(B, 2, 'panda', 10);
  const failing: Database = {
    withTenant: (scope, work) =>
      scope.tenantId === A ? Promise.reject(new Error('down')) : app.withTenant(scope, work),
    close: () => Promise.resolve(),
  };

  await expect(new SearchSweep({} as PgBoss, failing, ops, log).run()).rejects.toThrow(
    '1 tenants could not be swept',
  );
  expect(await indexed(fine, 'panda')).toEqual([true, true]);
  expect(await indexed(broken, 'tiger')).toEqual([false]);
  expect(await marks(A)).toBe(1);
  expect(output).toContain('The search index of a tenant could not be swept');
});

test('an item that a command holds keeps its mark, and the rest of the batch goes on', async () => {
  const ids = await staleItems(A, 3, 'koala', 5);
  const [held] = ids;
  // Another connection holds the lock of the first item, as a long command would.
  const locker = new pg.Client({ connectionString: ownerUrl });
  await locker.connect();
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM items WHERE id = $1 FOR UPDATE', [held]);

    const result = await new SearchSweep({} as PgBoss, app, ops, log).run();
    expect(result).toEqual({ count: 2, failed: 1 });
    expect(await indexed(ids, 'koala')).toEqual([false, true, true]);
    expect(await marks(A)).toBe(1);
    expect(output).toContain('A search index rewrite failed');
  } finally {
    await locker.query('ROLLBACK');
    await locker.end();
  }

  // Once the command ends, the next run takes the item on.
  expect(await new SearchSweep({} as PgBoss, app, ops, log).run()).toEqual({
    count: 1,
    failed: 0,
  });
  expect(await indexed(ids, 'koala')).toEqual([true, true, true]);
});

test('a second run, or a rewrite after a commit beside it, changes nothing more', async () => {
  const ids = await staleItems(A, 2, 'zebu', 5);
  const sweep = new SearchSweep({} as PgBoss, app, ops, log);
  expect(await sweep.run()).toEqual({ count: 2, failed: 0 });
  const stamps = async () =>
    (
      await owner.query<{ updated_at: Date; search_norm: string }>(
        `SELECT updated_at, search_norm::text FROM items WHERE id = ANY($1) ORDER BY id`,
        [ids],
      )
    ).rows;
  const before = await stamps();

  // A mark that a commit's own rewrite already took on, and the same item marked again with nothing changed.
  await owner.query(`INSERT INTO search_dirty (tenant_id, item_id) VALUES ($1, $2)`, [A, ids[0]]);
  await app.withTenant({ tenantId: A }, (tx) => refreshItemSearch(tx, [ids[1] ?? '']));
  expect(await sweep.run()).toEqual({ count: 1, failed: 0 });
  expect(await sweep.run()).toEqual({ count: 0, failed: 0 });
  // The rows whose index was right are left alone: devices get nothing again.
  expect(await stamps()).toEqual(before);
  expect(await marks(A)).toBe(0);
});

/** Marks of items that are gone, `minutes` ago: a rewrite finds no item and drops them. */
const markGone = (tenant: string, count: number, minutes: number) =>
  owner.query(
    `INSERT INTO search_dirty (tenant_id, item_id, created_at)
      SELECT $1, gen_random_uuid(), now() - make_interval(mins => $3) FROM generate_series(1, $2)`,
    [tenant, count, minutes],
  );

test('[T3.5-01] shares a run among many tenants and serves the others first when it has no room for all', async () => {
  // Six tenants with 4 marks each, the first the oldest. A run has room for 6 items, 2 per tenant at least.
  const tenants = [A, B, ...OTHERS];
  for (const [index, tenant] of tenants.entries()) await markGone(tenant, 4, 60 - index);
  const sweep = new SearchSweep({} as PgBoss, app, ops, log, {
    perTenant: 4,
    perRun: 6,
    minShare: 2,
  });
  const counts = async () => Promise.all(tenants.map(marks));

  // Oldest first: the first three tenants, 2 each.
  expect(await sweep.run()).toEqual({ count: 6, failed: 0 });
  expect(await counts()).toEqual([2, 2, 2, 4, 4, 4]);
  // The three it did not serve come first now, although their marks are newer.
  expect(await sweep.run()).toEqual({ count: 6, failed: 0 });
  expect(await counts()).toEqual([2, 2, 2, 2, 2, 2]);
  expect(await sweep.run()).toEqual({ count: 6, failed: 0 });
  expect(await counts()).toEqual([0, 0, 0, 2, 2, 2]);
  expect(await sweep.run()).toEqual({ count: 6, failed: 0 });
  expect(await counts()).toEqual([0, 0, 0, 0, 0, 0]);
});

test('gives the share of a tenant without more marks to the others', async () => {
  await markGone(A, 1, 30);
  await markGone(B, 9, 20);
  const sweep = new SearchSweep({} as PgBoss, app, ops, log, {
    perTenant: 8,
    perRun: 10,
    minShare: 1,
  });
  // 5 each at first; A needs 1, so B gets 3 more in the next pass, up to its limit of 8.
  expect(await sweep.run()).toEqual({ count: 9, failed: 0 });
  expect([await marks(A), await marks(B)]).toEqual([0, 1]);
});

test('a run that pg-boss aborts, or that runs out of time, stops between items and reports the backlog', async () => {
  const gauge = vi.spyOn(measure, 'searchBacklog');
  await markGone(A, 3, 5);
  const sweep = new SearchSweep({} as PgBoss, app, ops, log);
  expect(await sweep.run(AbortSignal.abort())).toEqual({ count: 0, failed: 0, stopped: true });
  expect(await marks(A)).toBe(3);
  // Reported at the start and at the end, so a run that hangs still shows the backlog.
  expect(gauge).toHaveBeenCalledTimes(2);
  expect(gauge.mock.calls[0]?.[0]).toMatchObject({ marks: 3 });
  expect(output).toContain('"code":"stopped"');

  const late = new SearchSweep({} as PgBoss, app, ops, log, { budgetMs: 0 });
  expect(await late.run()).toEqual({ count: 0, failed: 0, stopped: true });
  expect(await sweep.run()).toEqual({ count: 3, failed: 0 });
});

test('[T3.5-01] serves every wave of tenants in turn, whichever worker runs the sweep', async () => {
  // Three waves of two tenants, each with one rename's marks at one time: A before B before C. A run has room for two
  // tenants. By the oldest mark alone, A would stay first until done, and C wait for A and B.
  const waves = [
    [A, B],
    [OTHERS[0] ?? '', OTHERS[1] ?? ''],
    [OTHERS[2] ?? '', OTHERS[3] ?? ''],
  ];
  for (const [index, wave] of waves.entries()) {
    for (const tenant of wave) await markGone(tenant, 6, 60 - 10 * index);
  }
  const counts = async () => Promise.all(waves.flat().map(marks));
  // A new worker for every run, as after a restart or on another process: the turn is in the database.
  const run = () =>
    new SearchSweep({} as PgBoss, app, ops, log, { perTenant: 2, perRun: 4, minShare: 2 }).run();

  await run();
  expect(await counts()).toEqual([4, 4, 6, 6, 6, 6]);
  await run();
  expect(await counts()).toEqual([4, 4, 4, 4, 6, 6]);
  await run();
  expect(await counts()).toEqual([4, 4, 4, 4, 4, 4]);
  // Then wave A again, served longest ago.
  await run();
  expect(await counts()).toEqual([2, 2, 4, 4, 4, 4]);
  const turns = await owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM search_sweeps`);
  expect(turns.rows).toEqual([{ n: 6 }]);
});

test('an abort in the middle of a run stops within the share of a tenant', async () => {
  await markGone(A, 10, 5);
  const stop = new AbortController();
  let transactions = 0;
  // pg-boss aborts the job while the run rewrites: after the note of the turn, the read of the marks and two items.
  const aborting: Database = {
    withTenant: (scope, work) => {
      transactions += 1;
      if (transactions === 5) stop.abort();
      return app.withTenant(scope, work);
    },
    close: () => Promise.resolve(),
  };
  const result = await new SearchSweep({} as PgBoss, aborting, ops, log).run(stop.signal);
  expect(result).toEqual({ count: 3, failed: 0, stopped: true });
  expect(await marks(A)).toBe(7);
});

test('leaves a tenant whose items commands hold after the lock timeouts the limits allow', async () => {
  // In one commit: a later commit would rewrite the earlier marks itself (`SWEEP`).
  const [one, two, three, four, last] = await staleItems(A, 5, 'okapi', 5);
  const ids = [one, two, three, four];
  const free = [last];
  // The free item is marked last, so the sweep meets the held ones first.
  await owner.query(`UPDATE search_dirty SET created_at = now() WHERE item_id = $1`, [last]);
  const locker = new pg.Client({ connectionString: ownerUrl });
  await locker.connect();
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM items WHERE id = ANY($1) FOR UPDATE', [ids]);
    const sweep = new SearchSweep({} as PgBoss, app, ops, log, { maxLockTimeouts: 2 });
    // Two lock timeouts of 2 s, then the tenant waits for the next run: the free item too.
    expect(await sweep.run()).toEqual({ count: 0, failed: 2 });
    expect(await indexed(free, 'okapi')).toEqual([false]);
    expect(await marks(A)).toBe(5);
  } finally {
    await locker.query('ROLLBACK');
    await locker.end();
  }
});
