// SPDX-License-Identifier: AGPL-3.0-only
// The role of dashboards (T0.8-15, 02-architecture §9.2, 06-quality §8.1): `dawwen_reporting` reads the views of the
// schema `reporting`, across tenants, and is refused every table.
import { randomUUID } from 'node:crypto';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { lintDatabase } from './lint/lint.js';
import { migrate } from './migrate.js';
import { REPORTING_SCHEMA, REPORTING_VIEWS } from './reporting.js';

let postgres: TestPostgres;
let owner: pg.Client;
let reporting: pg.Client;
let ownerUrl: string;
const [A, B] = [randomUUID(), randomUUID()];

/** One made-up call to a model. */
async function call(tenant: string, at: string, fields: Record<string, unknown> = {}) {
  const row = {
    id: randomUUID(),
    tenant_id: tenant,
    task_key: 'extract.items',
    config_hash: 'c0ffee',
    prompt_version: 'v1',
    requested_chain: ['model-a', 'model-b'],
    served_model: 'model-a',
    input_tokens: 100,
    output_tokens: 20,
    cost_usd: 0.25,
    cost_source: 'provider_reported',
    latency_ms: 1000,
    zdr: true,
    third_party: false,
    status: 'done',
    created_at: at,
    ...fields,
  };
  const columns = Object.keys(row);
  const values = columns.map((_, n) => `$${n + 1}`).join(', ');
  await owner.query(
    `INSERT INTO ai_usage (${columns.join(', ')}) VALUES (${values})`,
    Object.values(row),
  );
}

beforeAll(async () => {
  postgres = await startPostgres();
  const database = await postgres.createDatabase();
  ownerUrl = database.ownerUrl;
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  reporting = new pg.Client({ connectionString: database.reportingUrl });
  await Promise.all([owner.connect(), reporting.connect()]);
  await owner.query(
    `INSERT INTO tenants (id, name, synthetic) VALUES ($1, 'مكتب أ', false), ($2, 'تجريبي', true)`,
    [A, B],
  );
  await call(A, '2026-12-01T10:00:00Z');
  await call(A, '2026-12-01T12:00:00Z', { latency_ms: 3000, cost_usd: 0.5, fallback_depth: 1 });
  // 23:30 in UTC on the 1st is 01:30 on the 2nd in Cairo.
  await call(A, '2026-12-01T23:30:00Z');
  await call(A, '2026-12-01T13:00:00Z', {
    status: 'failed',
    cost_usd: null,
    cost_source: null,
    error_code: 'E_TIMEOUT',
  });
  await call(B, '2026-12-01T10:00:00Z', { cost_usd: 0.1 });
  // A second request to a slow model (03-ai §2.1 rule 3): it starts at the next model, but it is no fallback.
  await call(A, '2026-12-01T14:00:00Z', {
    served_model: 'model-b',
    fallback_depth: 1,
    hedged: true,
  });
  const boss = new PgBoss({ connectionString: ownerUrl, supervise: false, schedule: false });
  await boss.start();
  await boss.createQueue('reporting.test');
  await boss.send('reporting.test', { capture_id: randomUUID() });
  await boss.stop({ graceful: false });
}, 120_000);

afterAll(async () => {
  await Promise.all([owner?.end(), reporting?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);

describe('dawwen_reporting', () => {
  test('is refused every table and view outside the schema reporting', async () => {
    const { rows } = await owner.query<{ name: string }>(
      `SELECT format('%I.%I', n.nspname, c.relname) AS name
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname <> ALL($1)
           AND n.nspname NOT LIKE 'pg\\_%'
         ORDER BY 1`,
      [['information_schema', REPORTING_SCHEMA]],
    );
    // Every schema of the product: its tables, the job queue and the list of migrations.
    expect(rows.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['public.ai_usage', 'public.tenants', 'pgboss.job', 'pgboss.queue']),
    );
    for (const { name } of rows) {
      await expect(reporting.query(`SELECT FROM ${name} LIMIT 1`), name).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  test('cannot write to the views or make objects', async () => {
    await expect(reporting.query(`DELETE FROM ${REPORTING_SCHEMA}.queue_stats`)).rejects.toThrow(
      /permission denied|cannot delete/,
    );
    await expect(
      reporting.query(`CREATE VIEW ${REPORTING_SCHEMA}.copy AS SELECT 1`),
    ).rejects.toThrow(/permission denied/);
  });

  test('reads ids, enums and numbers only', async () => {
    const { rows } = await owner.query<{ view: string; column: string; type: string }>(
      // Not information_schema: it lists only the columns that the role asking may read.
      `SELECT c.relname AS view, a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type
         FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
         WHERE c.relnamespace = $1::regnamespace AND a.attnum > 0 AND NOT a.attisdropped
         ORDER BY c.relname, a.attnum`,
      [REPORTING_SCHEMA],
    );
    expect([...new Set(rows.map(({ view }) => view))]).toEqual(Object.keys(REPORTING_VIEWS).sort());
    // The only text: names that the code gives, never what a user wrote.
    const texts = rows.filter(({ type }) => type === 'text');
    expect(texts.map(({ view, column }) => `${view}.${column}`)).toEqual([
      'ai_usage_daily.task_key',
      'ai_usage_daily.model',
      'queue_stats.queue',
      'queue_stats.policy',
      'queue_stats.dead_letter',
    ]);
  });
});

test('ai_usage_daily adds up the calls of every tenant by Cairo day, task and model', async () => {
  const { rows } = await reporting.query(
    `SELECT tenant_id, synthetic, day::text, task_key, model, calls, failed, fallbacks, hedged,
            input_tokens::int, cost_usd::float, cost_unknown, latency_p50_ms, latency_p95_ms
       FROM ${REPORTING_SCHEMA}.ai_usage_daily ORDER BY synthetic, day, model`,
  );
  expect(rows).toEqual([
    {
      tenant_id: A,
      synthetic: false,
      day: '2026-12-01',
      task_key: 'extract.items',
      model: 'model-a',
      calls: 3,
      failed: 1,
      fallbacks: 1,
      hedged: 0,
      input_tokens: 300,
      cost_usd: 0.75,
      cost_unknown: 1,
      latency_p50_ms: 1000,
      latency_p95_ms: 2800,
    },
    expect.objectContaining({ model: 'model-b', calls: 1, fallbacks: 0, hedged: 1 }),
    expect.objectContaining({ tenant_id: A, day: '2026-12-02', calls: 1, cost_usd: 0.25 }),
    expect.objectContaining({ tenant_id: B, synthetic: true, calls: 1, cost_usd: 0.1 }),
  ]);
});

test('ai_budgets_current shows the cap and spend of this Cairo month per tenant and scope', async () => {
  const month = `date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date`;
  await owner.query(
    `INSERT INTO ai_budgets (id, tenant_id, scope, period_start, cap_usd, spent_usd, state, escalations_today, escalations_day)
       VALUES ($1, $3, 'ai', ${month}, 50, 40, 'degraded', 2, (now() AT TIME ZONE 'Africa/Cairo')::date),
              ($2, $3, 'ai', (${month} - interval '1 month')::date, 50, 50, 'capped', 3, '2026-01-01'),
              ($4, $5, 'ops', ${month}, 10, 1, 'ok', 1, '2026-01-01')`,
    [randomUUID(), randomUUID(), A, randomUUID(), B],
  );
  const { rows } = await reporting.query(
    `SELECT tenant_id, synthetic, scope, cap_usd::float, spent_usd::float, state, spent_ratio, escalations_today,
            escalation_cap
       FROM ${REPORTING_SCHEMA}.ai_budgets_current ORDER BY synthetic`,
  );
  expect(rows).toEqual([
    {
      tenant_id: A,
      synthetic: false,
      scope: 'ai',
      cap_usd: 50,
      spent_usd: 40,
      state: 'degraded',
      spent_ratio: 0.8,
      escalations_today: 2,
      escalation_cap: 4,
    },
    // An old day's counter reads as none today.
    expect.objectContaining({ tenant_id: B, scope: 'ops', spent_ratio: 0.1, escalations_today: 0 }),
  ]);
});

test('queue_stats shows the counts of each queue, not its jobs', async () => {
  const { rows } = await reporting.query(
    `SELECT queue, policy, total_count FROM ${REPORTING_SCHEMA}.queue_stats
       WHERE queue = 'reporting.test'`,
  );
  expect(rows).toMatchObject([{ queue: 'reporting.test', policy: 'standard' }]);
  expect(typeof (rows[0] as { total_count?: unknown }).total_count).toBe('number');
});

test('migrating again keeps the views, and the database passes db:lint', async () => {
  await migrate(ownerUrl);
  const { rows } = await reporting.query(
    `SELECT count(*)::int AS n FROM ${REPORTING_SCHEMA}.ai_usage_daily`,
  );
  expect(rows).toEqual([{ n: 4 }]);
  expect(await lintDatabase(ownerUrl)).toEqual([]);
});

test('a migration may change a column that a view reads', async () => {
  // migrate() takes the views away first. With them in place, Postgres refuses the change.
  await expect(owner.query('ALTER TABLE ai_usage ALTER latency_ms TYPE bigint')).rejects.toThrow(
    /used by a view/,
  );
  await owner.query(`DROP SCHEMA ${REPORTING_SCHEMA} CASCADE`);
  await owner.query('ALTER TABLE ai_usage ALTER latency_ms TYPE bigint');
  await owner.query('ALTER TABLE ai_usage ALTER latency_ms TYPE integer');
  await migrate(ownerUrl);
  expect(await lintDatabase(ownerUrl)).toEqual([]);
});
