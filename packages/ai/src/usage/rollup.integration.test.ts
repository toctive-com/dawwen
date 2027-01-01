// SPDX-License-Identifier: AGPL-3.0-only
// Daily rollups per Cairo day and the reconciliation with OpenRouter's activity, on a real Postgres (F0.8, T0.8-08).
import { readFileSync } from 'node:fs';
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { createDatabase, type Database, migrate } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type ActivityRow, type ActivitySource, reconcileDay } from './activity.js';
import { rollupDay } from './rollup.js';

const [TENANT, OTHER] = [testId(1), testId(2)];
const NOW = new Date('2026-12-31T08:00:00Z');
const GEMINI = 'google/gemini-3.5-flash-20261104';
const MINI = 'openai/gpt-5.5-mini';

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  await owner.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a'), ($2, 'b')`, [TENANT, OTHER]);
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);
beforeEach(async () => {
  await owner.query('TRUNCATE ai_usage, ai_usage_rollups, ai_cost_reconciliations');
});

interface Call {
  tenant?: string;
  at: string;
  task?: string;
  model?: string | null;
  cost?: number | null;
  source?: 'provider_reported' | 'estimated';
  status?: 'done' | 'failed' | 'cancelled';
  latency?: number;
  depth?: number;
  hedged?: boolean;
  generation?: string | null;
  tokens?: [input: number, output: number];
}
/** A made-up call. */
async function call({
  tenant = TENANT,
  at,
  task = 'extract.items',
  model = GEMINI,
  cost = 0.01,
  source = 'provider_reported',
  status = 'done',
  latency = 1000,
  depth = 0,
  hedged = false,
  generation = 'gen-x',
  tokens = [100, 10],
}: Call): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO ai_usage (id, tenant_id, task_key, config_hash, prompt_version, requested_chain, served_model,
        generation_id, fallback_depth, input_tokens, output_tokens, cost_usd, cost_source, latency_ms, hedged, zdr,
        third_party, status, created_at)
      VALUES (gen_random_uuid(), $1, $2, 'c', 'v', '{m}', $3, $4, $5, $6, $7, $8, $9, $10, $11, false, false, $12, $13)
      RETURNING id`,
    [
      tenant,
      task,
      model,
      generation,
      depth,
      tokens[0],
      tokens[1],
      cost,
      cost === null ? null : source,
      latency,
      hedged,
      status,
      at,
    ],
  );
  return rows[0]!.id;
}

const rollups = async (tenant = TENANT) =>
  (
    await owner.query<Record<string, unknown>>(
      `SELECT day::text, task_key, model, workspace_id, calls, failed, cancelled, fallbacks, hedged,
          input_tokens::int, output_tokens::int, cost_usd::float, estimated, cost_unknown, latency_p50_ms,
          latency_p95_ms
        FROM ai_usage_rollups WHERE tenant_id = $1 ORDER BY day, task_key, model`,
      [tenant],
    )
  ).rows;

describe('Cairo days', () => {
  test('[F0.8] a call at 23:30 UTC belongs to the next Cairo day, one at 21:59 UTC to its own', async () => {
    // Winter: Cairo is UTC+2, so the day of 31 December starts at 22:00 UTC on the 30th.
    await call({ at: '2026-12-30T21:59:59Z', cost: 0.1 });
    await call({ at: '2026-12-30T22:00:00Z', cost: 0.2 });
    await call({ at: '2026-12-30T23:30:00Z', cost: 0.3 });
    await call({ at: '2026-12-31T21:59:59.999Z', cost: 0.4 });
    await call({ at: '2026-12-31T22:00:00Z', cost: 0.5 });
    const days = await Promise.all(
      ['2026-12-30', '2026-12-31', '2027-01-01'].map((day) => rollupDay(app, TENANT, day)),
    );
    expect(days.map(({ day, calls, costUsd }) => ({ day, calls, costUsd }))).toEqual([
      { day: '2026-12-30', calls: 1, costUsd: 0.1 },
      { day: '2026-12-31', calls: 3, costUsd: 0.9 },
      { day: '2027-01-01', calls: 1, costUsd: 0.5 },
    ]);
  });

  test('the spring day has 23 hours and the autumn day 25, as in Postgres', async () => {
    // 24 April 2026: 00:00 does not exist, the day starts at 01:00 (22:00 UTC) and ends at 21:00 UTC.
    await call({ at: '2026-04-23T21:59:00Z' });
    await call({ at: '2026-04-23T22:00:00Z' });
    await call({ at: '2026-04-24T20:59:00Z' });
    await call({ at: '2026-04-24T21:00:00Z' });
    // 29 October 2026: 23:00 happens twice; the day ends at 22:00 UTC.
    await call({ at: '2026-10-28T20:59:00Z' });
    await call({ at: '2026-10-28T21:00:00Z' });
    await call({ at: '2026-10-29T21:59:00Z' });
    await call({ at: '2026-10-29T22:00:00Z' });
    expect((await rollupDay(app, TENANT, '2026-04-24')).calls).toBe(2);
    expect((await rollupDay(app, TENANT, '2026-10-29')).calls).toBe(2);
    // Every call is in exactly one day, the one Postgres gives in Cairo.
    for (const day of ['2026-04-23', '2026-04-25', '2026-10-28', '2026-10-30']) {
      await rollupDay(app, TENANT, day);
    }
    const { rows } = await owner.query<{ day: string; calls: number }>(
      `SELECT (created_at AT TIME ZONE 'Africa/Cairo')::date::text AS day, count(*)::int AS calls
        FROM ai_usage GROUP BY 1 ORDER BY 1`,
    );
    expect((await rollups()).map(({ day, calls }) => ({ day, calls }))).toEqual(rows);
  });
});

describe('the rollup of a day', () => {
  test('sums per task and model: counts, tokens, cost, estimates, unknown costs and latencies', async () => {
    const at = '2026-12-29T10:00:00Z';
    await call({ at, cost: 0.01, latency: 1000, tokens: [100, 10] });
    await call({ at, cost: 0.02, latency: 3000, tokens: [200, 20], source: 'estimated' });
    await call({ at, cost: null, status: 'cancelled', latency: 2000, tokens: [0, 0] });
    await call({ at, model: MINI, depth: 1, cost: 0.05 });
    await call({ at, model: MINI, hedged: true, depth: 1, cost: 0.05 });
    await call({ at, model: null, cost: null, status: 'failed', generation: null });
    await call({ at, task: 'text.cleanup', cost: 0.001 });
    const result = await rollupDay(app, TENANT, '2026-12-29', { now: NOW });
    expect(result).toEqual({ day: '2026-12-29', rows: 4, calls: 7, costUsd: 0.131 });
    expect(await rollups()).toEqual([
      expect.objectContaining({
        task_key: 'extract.items',
        model: GEMINI,
        workspace_id: null,
        calls: 3,
        cancelled: 1,
        input_tokens: 300,
        output_tokens: 30,
        cost_usd: 0.03,
        estimated: 1,
        cost_unknown: 1,
        latency_p50_ms: 2000,
        latency_p95_ms: 2900,
      }),
      expect.objectContaining({ model: MINI, calls: 2, fallbacks: 1, hedged: 1, cost_usd: 0.1 }),
      expect.objectContaining({ model: null, calls: 1, failed: 1, cost_unknown: 1, cost_usd: 0 }),
      expect.objectContaining({ task_key: 'text.cleanup', calls: 1, cost_usd: 0.001 }),
    ]);
  });

  test('a recompute writes the same rows, and counts a cost that arrived late', async () => {
    const at = '2026-12-29T10:00:00Z';
    await call({ at, cost: 0.01 });
    const late = await call({ at, cost: null, status: 'cancelled' });
    await rollupDay(app, TENANT, '2026-12-29');
    const first = await rollups();
    await rollupDay(app, TENANT, '2026-12-29');
    expect(await rollups()).toEqual(first);
    expect(first).toEqual([expect.objectContaining({ calls: 2, cost_usd: 0.01, cost_unknown: 1 })]);

    // The late usage fetch completes the cancelled stream (T0.8-07), then a row of the same day arrives.
    await owner.query(
      `UPDATE ai_usage SET cost_usd = 0.004, cost_source = 'provider_reported' WHERE id = $1`,
      [late],
    );
    await call({ at: '2026-12-29T21:30:00Z', cost: 0.002 });
    await rollupDay(app, TENANT, '2026-12-29');
    expect(await rollups()).toEqual([
      expect.objectContaining({ calls: 3, cost_usd: 0.016, cost_unknown: 0 }),
    ]);
  });

  test('a day whose calls are gone loses its rows', async () => {
    await call({ at: '2026-12-29T10:00:00Z' });
    await rollupDay(app, TENANT, '2026-12-29');
    await owner.query('DELETE FROM ai_usage');
    expect(await rollupDay(app, TENANT, '2026-12-29')).toMatchObject({ rows: 0, calls: 0 });
    expect(await rollups()).toEqual([]);
  });

  test('a tenant reads and writes only its own rollups (RLS)', async () => {
    await call({ at: '2026-12-29T10:00:00Z', cost: 0.01 });
    await call({ tenant: OTHER, at: '2026-12-29T10:00:00Z', cost: 0.07 });
    await rollupDay(app, TENANT, '2026-12-29');
    await rollupDay(app, OTHER, '2026-12-29');
    expect(await rollups(TENANT)).toEqual([expect.objectContaining({ cost_usd: 0.01 })]);
    expect(await rollups(OTHER)).toEqual([expect.objectContaining({ cost_usd: 0.07 })]);

    // Recomputing one tenant's day leaves the other's rows alone.
    await owner.query('DELETE FROM ai_usage WHERE tenant_id = $1', [TENANT]);
    await rollupDay(app, TENANT, '2026-12-29');
    expect(await rollups(OTHER)).toHaveLength(1);

    const seen = await app.withTenant({ tenantId: TENANT }, (tx) =>
      tx.execute('SELECT tenant_id FROM ai_usage_rollups'),
    );
    expect(seen.rows).toEqual([]);
    await expect(
      app.withTenant({ tenantId: TENANT }, (tx) =>
        tx.execute(
          `INSERT INTO ai_usage_rollups (id, tenant_id, day, task_key, calls, failed, cancelled, fallbacks, hedged,
              input_tokens, cached_tokens, output_tokens, reasoning_tokens, audio_seconds, cost_usd, estimated,
              cost_unknown, computed_at)
            VALUES (gen_random_uuid(), '${OTHER}', '2026-12-29', 'x', 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, now())`,
        ),
      ),
    ).rejects.toThrow(/42501/);
  });

  test('the checks refuse a row whose counts do not add up', async () => {
    await expect(
      owner.query(
        `INSERT INTO ai_usage_rollups (id, tenant_id, day, task_key, calls, failed, cancelled, fallbacks, hedged,
            input_tokens, cached_tokens, output_tokens, reasoning_tokens, audio_seconds, cost_usd, estimated,
            cost_unknown, computed_at)
          VALUES (gen_random_uuid(), $1, '2026-12-29', 'x', 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, now())`,
        [TENANT],
      ),
    ).rejects.toThrow(/ai_usage_rollups_counts_check/);
  });
});

describe('the reconciliation with OpenRouter', () => {
  const recording = JSON.parse(
    readFileSync(new URL('fixtures/openrouter-activity.json', import.meta.url), 'utf8'),
  ) as { cases: { id: string; date: string; body: { data?: ActivityRow[] } }[] };
  /** The recorded answers by day, as OpenRouter would give them for the key. */
  const activity: ActivitySource & { asked: string[] } = {
    asked: [],
    read(day, keyHash) {
      this.asked.push(`${day} ${keyHash}`);
      const found = recording.cases.find((entry) => entry.date === day && entry.body.data);
      return Promise.resolve(found?.body.data ?? []);
    },
  };
  const stored = async () =>
    (
      await owner.query<Record<string, unknown>>(
        `SELECT tenant_id, day::text, scope, model, our_calls, our_cost_usd::float, their_requests,
            their_cost_usd::float, drift_usd::float, mismatch
          FROM ai_cost_reconciliations ORDER BY day, scope, model NULLS FIRST`,
      )
    ).rows;

  test('[F0.8-AC3] a day within 1 % is stored without a mismatch, summed over the tenants by UTC day', async () => {
    // 28 December in UTC: the call at 23:30 UTC is 29 December in Cairo, but OpenRouter counts it on the 28th.
    for (let index = 0; index < 40; index++) {
      await call({ at: '2026-12-28T10:00:00Z', cost: 0.0103086 });
    }
    for (let index = 0; index < 9; index++) {
      await call({ tenant: OTHER, at: '2026-12-28T12:00:00Z', cost: 0.0100001 });
    }
    await call({ tenant: OTHER, at: '2026-12-28T23:30:00Z', cost: 0.0100001 });
    for (let index = 0; index < 8; index++) {
      await call({
        model: 'openai/gpt-5.5-mini-2026-09-15',
        at: '2026-12-28T15:00:00Z',
        cost: 0.03125,
      });
    }
    // Not seen by OpenRouter: no generation id. Outside the UTC day: the 27th and the 29th.
    await call({ at: '2026-12-28T16:00:00Z', model: null, cost: null, generation: null });
    await call({ at: '2026-12-27T23:59:00Z', cost: 5 });
    await call({ at: '2026-12-29T00:00:00Z', cost: 5 });

    const rows = await reconcileDay({
      db: app,
      tenantIds: [TENANT, OTHER],
      activity,
      keyHash: 'main-hash',
      scope: 'ai',
      day: '2026-12-28',
      now: NOW,
    });
    expect(activity.asked).toContain('2026-12-28 main-hash');
    expect(rows[0]).toMatchObject({
      model: null,
      ourCalls: 58,
      theirRequests: 58,
      mismatch: false,
    });
    expect(Math.abs(rows[0]!.driftRatio)).toBeLessThan(0.01);
    expect(await stored()).toEqual([
      expect.objectContaining({ tenant_id: SYSTEM_TENANT_ID, model: null, mismatch: false }),
      expect.objectContaining({ model: 'google/gemini-3.5-flash', our_calls: 50, mismatch: false }),
      expect.objectContaining({ model: 'openai/gpt-5.5-mini', our_calls: 8, our_cost_usd: 0.25 }),
    ]);
  });

  test('[F0.8-AC3] a day OpenRouter charged more is stored as a mismatch, and a rerun replaces it', async () => {
    for (let index = 0; index < 25; index++) {
      await call({ model: 'google/gemini-3.5-flash', at: '2026-12-29T09:00:00Z', cost: 0.02 });
    }
    await call({ at: '2026-12-29T09:00:00Z', cost: null, status: 'cancelled' });
    const options = {
      db: app,
      tenantIds: [TENANT],
      activity,
      keyHash: 'main-hash',
      scope: 'ai' as const,
      day: '2026-12-29',
      now: NOW,
    };
    const [total] = await reconcileDay(options);
    expect(total).toMatchObject({ mismatch: true, driftUsd: -0.1, ourCostUnknown: 1 });
    expect(await stored()).toEqual([
      expect.objectContaining({ model: null, drift_usd: -0.1, mismatch: true }),
      expect.objectContaining({ model: 'google/gemini-3.5-flash', mismatch: true }),
    ]);

    // The late usage fetch finds the missing cost; the next run clears the mismatch in place.
    await owner.query(
      `UPDATE ai_usage SET cost_usd = 0.1, cost_source = 'provider_reported' WHERE cost_usd IS NULL`,
    );
    await reconcileDay(options);
    expect(await stored()).toEqual([
      expect.objectContaining({ model: null, drift_usd: 0, mismatch: false }),
      expect.objectContaining({ model: 'google/gemini-3.5-flash', mismatch: false }),
    ]);
  });

  test('the comparison belongs to the system tenant: a tenant cannot read it', async () => {
    await reconcileDay({
      db: app,
      tenantIds: [TENANT],
      activity,
      keyHash: 'main-hash',
      scope: 'ai',
      day: '2026-12-27',
      now: NOW,
    });
    expect(await stored()).toHaveLength(1);
    const seen = await app.withTenant({ tenantId: TENANT }, (tx) =>
      tx.execute('SELECT id FROM ai_cost_reconciliations'),
    );
    expect(seen.rows).toEqual([]);
  });
});
