// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabase, type Database, migrate } from '@dawwen/db';
import { createLogger, measure } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { BUDGET_RECONCILE, BudgetReconcile } from './budget-reconcile.js';

const NOW = new Date('2026-12-15T10:00:00Z');
const [REAL, SYNTHETIC] = [testId(1), testId(2)];

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});
let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
let ops: Database;

/** A made-up call with this cost on 10 December. */
const usage = (tenant: string, cost: number) =>
  owner.query(
    `INSERT INTO ai_usage (id, tenant_id, task_key, config_hash, prompt_version, requested_chain, cost_usd,
        cost_source, latency_ms, zdr, third_party, status, created_at)
      VALUES (gen_random_uuid(), $1, 'extract.items', 'c', 'v', '{m}', $2, 'provider_reported', 1, false, false,
        'done', '2026-12-10T10:00:00Z')`,
    [tenant, cost],
  );

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 2, onError: () => undefined });
  await owner.query(
    `INSERT INTO tenants (id, name, synthetic) VALUES ($1, 'a', false), ($2, 'probe', true)`,
    [REAL, SYNTHETIC],
  );
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'mona@example.com', 'منى', 'ar', 'Africa/Cairo', 'owner')`,
    [testId(3), REAL],
  );
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);

test('is scheduled every quarter of an hour as a singleton job with retries', async () => {
  const boss = { createQueue: vi.fn(), updateQueue: vi.fn(), work: vi.fn(), schedule: vi.fn() };
  await new BudgetReconcile(
    boss as unknown as PgBoss,
    app,
    ops,
    log,
    () => NOW,
  ).onApplicationBootstrap();
  expect(boss.createQueue).toHaveBeenCalledWith(BUDGET_RECONCILE, { policy: 'singleton' });
  expect(boss.updateQueue).toHaveBeenCalledWith(
    BUDGET_RECONCILE,
    expect.objectContaining({ retryLimit: 2, deadLetter: 'dead_letters' }),
  );
  expect(boss.schedule).toHaveBeenCalledWith(BUDGET_RECONCILE, '*/15 * * * *', null, {
    tz: 'Africa/Cairo',
  });
});

test('[F0.8-AC3] sets each budget to the sum of its usage, reports drift and the gauge per scope', async () => {
  output = '';
  const gauge = vi.spyOn(measure, 'budgetSpent');
  // Usage that no call added to a budget: the reconciliation finds all of it.
  await usage(REAL, 30);
  await usage(REAL, 11);
  await usage(SYNTHETIC, 2);
  await new BudgetReconcile({} as PgBoss, app, ops, log, () => NOW).run();

  const { rows } = await owner.query<Record<string, unknown>>(
    `SELECT tenant_id, scope, cap_usd::float, spent_usd::float, state FROM ai_budgets ORDER BY scope`,
  );
  expect(rows).toEqual([
    { tenant_id: REAL, scope: 'ai', cap_usd: 50, spent_usd: 41, state: 'degraded' },
    { tenant_id: SYNTHETIC, scope: 'ops', cap_usd: 10, spent_usd: 2, state: 'ok' },
  ]);
  expect(gauge).toHaveBeenCalledWith([
    { scope: 'ai', ratio: 0.82 },
    { scope: 'ops', ratio: 0.2 },
  ]);
  const lines = output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(lines).toContainEqual(
    expect.objectContaining({
      msg: 'A budget drifted from its usage',
      tenant_id: REAL,
      scope: 'ai',
      cost_usd: 41,
    }),
  );
  expect(lines).toContainEqual(expect.objectContaining({ msg: 'Budgets reconciled', count: 2 }));
  // The owner of the real tenant is told at 50 and 80 %, and that $41 by the 10th runs ahead of the month, once each.
  const notes = await owner.query(
    `SELECT kind, payload->>'level' AS level FROM notifications ORDER BY kind, level`,
  );
  expect(notes.rows).toEqual([
    { kind: 'budget_alert', level: '50' },
    { kind: 'budget_alert', level: '80' },
    { kind: 'budget_pace', level: null },
  ]);

  output = '';
  await new BudgetReconcile({} as PgBoss, app, ops, log, () => NOW).run();
  expect(output).not.toContain('drifted');
  expect((await owner.query(`SELECT count(*)::int AS n FROM notifications`)).rows).toEqual([
    { n: 3 },
  ]);
  gauge.mockRestore();
});
