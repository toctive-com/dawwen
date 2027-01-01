// SPDX-License-Identifier: AGPL-3.0-only
// The jobs `ai.usage.rollup` and `ai.cost.reconcile` on a real Postgres, with OpenRouter's activity answered from the
// recorded fixture of packages/ai through the real HTTP client and a fake fetch (F0.8, T0.8-08).
import { readFileSync } from 'node:fs';
import { createOpenRouterActivity } from '@dawwen/ai';
import { createDatabase, type Database, migrate } from '@dawwen/db';
import { createLogger, measure } from '@dawwen/observability';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { COST_RECONCILE, type CostKeys, CostRollups, USAGE_ROLLUP } from './cost-rollups.js';

/** 10:00 in Cairo on 30 December: the Cairo days 28–30 roll up; the UTC days 27–29 are complete. */
const NOW = new Date('2026-12-30T08:00:00Z');
const [REAL, SYNTHETIC] = [testId(1), testId(2)];
const [MAIN_HASH, OPS_HASH] = ['a'.repeat(64), 'b'.repeat(64)];
const GEMINI = 'google/gemini-3.5-flash-20261104';

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});
const lines = () =>
  output
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
let ops: Database;

const recording = JSON.parse(
  readFileSync(
    new URL('../../../packages/ai/src/usage/fixtures/openrouter-activity.json', import.meta.url),
    'utf8',
  ),
) as { cases: { id: string; date: string; status: number; body: unknown }[] };

const urlOf = (input: string | URL | Request) =>
  new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/**
 * OpenRouter, answering the main key from the recording and the ops key with no activity. `failWith` gives the status
 * of a request that fails, by day and key hash; undefined answers.
 */
function openRouter({
  failWith = () => undefined,
}: { failWith?: (day: string | null, hash: string | null) => number | undefined } = {}) {
  const fetch = vi.fn<typeof globalThis.fetch>((input) => {
    const url = urlOf(input);
    const [day, hash] = [url.searchParams.get('date'), url.searchParams.get('api_key_hash')];
    const status = failWith(day, hash);
    if (status !== undefined) {
      return Promise.resolve(Response.json({ error: { code: status } }, { status }));
    }
    const found =
      hash === MAIN_HASH &&
      recording.cases.find((entry) => entry.date === day && entry.status === 200);
    return Promise.resolve(Response.json(found ? found.body : { data: [] }));
  });
  const keys: CostKeys = {
    activity: createOpenRouterActivity({ managementKey: 'mgmt-test', fetch }),
    hashes: { ai: MAIN_HASH, ops: OPS_HASH },
  };
  return { fetch, keys };
}

/** Made-up calls. */
async function calls(tenant: string, at: string, count: number, cost: number, model = GEMINI) {
  for (let index = 0; index < count; index++) {
    await owner.query(
      `INSERT INTO ai_usage (id, tenant_id, task_key, config_hash, prompt_version, requested_chain, served_model,
          generation_id, cost_usd, cost_source, latency_ms, zdr, third_party, status, created_at)
        VALUES (gen_random_uuid(), $1, 'extract.items', 'c', 'v', '{m}', $2, 'gen-x', $3, 'provider_reported', 900,
          false, false, 'done', $4)`,
      [tenant, model, cost, at],
    );
  }
}

const jobs = (keys?: CostKeys) => new CostRollups({} as PgBoss, app, ops, log, () => NOW, keys);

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
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), ops?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);
beforeEach(async () => {
  output = '';
  vi.restoreAllMocks();
  await owner.query('TRUNCATE ai_usage, ai_usage_rollups, ai_cost_reconciliations');
});

describe('scheduling', () => {
  const boss = () => ({
    createQueue: vi.fn(),
    updateQueue: vi.fn(),
    work: vi.fn(),
    schedule: vi.fn(),
    unschedule: vi.fn(),
  });

  test('rolls up hourly and reconciles daily at 04:30 Cairo, both singletons with retries', async () => {
    const queue = boss();
    await new CostRollups(
      queue as unknown as PgBoss,
      app,
      ops,
      log,
      () => NOW,
      openRouter().keys,
    ).onApplicationBootstrap();
    for (const name of [USAGE_ROLLUP, COST_RECONCILE]) {
      expect(queue.createQueue).toHaveBeenCalledWith(name, { policy: 'singleton' });
      expect(queue.updateQueue).toHaveBeenCalledWith(
        name,
        expect.objectContaining({ retryLimit: 2, deadLetter: 'dead_letters' }),
      );
    }
    expect(queue.schedule).toHaveBeenCalledWith(USAGE_ROLLUP, '5 * * * *', null, {
      tz: 'Africa/Cairo',
    });
    expect(queue.schedule).toHaveBeenCalledWith(COST_RECONCILE, '30 4 * * *', null, {
      tz: 'Africa/Cairo',
    });
  });

  test('without a management key the reconciliation is off and unscheduled', async () => {
    const queue = boss();
    await new CostRollups(
      queue as unknown as PgBoss,
      app,
      ops,
      log,
      () => NOW,
      undefined,
    ).onApplicationBootstrap();
    expect(queue.schedule).toHaveBeenCalledTimes(1);
    expect(queue.unschedule).toHaveBeenCalledWith(COST_RECONCILE);
    expect(queue.work).not.toHaveBeenCalledWith(COST_RECONCILE, expect.anything());
  });
});

describe('ai.usage.rollup', () => {
  test('[F0.8-AC8] writes the last three Cairo days of real tenants; synthetic tenants have no rollups', async () => {
    await calls(REAL, '2026-12-27T21:59:00Z', 1, 1); // 27 December in Cairo: too old
    await calls(REAL, '2026-12-27T22:00:00Z', 2, 0.01); // 28 December
    await calls(REAL, '2026-12-29T23:00:00Z', 1, 0.02); // 30 December, still the 29th in UTC
    await calls(SYNTHETIC, '2026-12-29T10:00:00Z', 5, 0.5);
    await jobs().rollup();
    const { rows } = await owner.query<Record<string, unknown>>(
      `SELECT tenant_id, day::text, calls, cost_usd::float FROM ai_usage_rollups ORDER BY day`,
    );
    expect(rows).toEqual([
      { tenant_id: REAL, day: '2026-12-28', calls: 2, cost_usd: 0.02 },
      { tenant_id: REAL, day: '2026-12-30', calls: 1, cost_usd: 0.02 },
    ]);
    expect(lines()).toContainEqual(
      expect.objectContaining({ msg: 'Cost rollups written', count: 2 }),
    );
  });

  test('a job with a day recomputes that day only; a malformed day fails', async () => {
    await calls(REAL, '2026-12-01T10:00:00Z', 3, 0.01);
    await calls(REAL, '2026-12-30T07:00:00Z', 1, 0.01);
    await jobs().rollup({ data: { day: '2026-12-01' } });
    const { rows } = await owner.query<Record<string, unknown>>(
      `SELECT day::text, calls FROM ai_usage_rollups`,
    );
    expect(rows).toEqual([{ day: '2026-12-01', calls: 3 }]);
    await expect(jobs().rollup({ data: { day: '1 December' } })).rejects.toThrow(/YYYY-MM-DD/);
  });
});

describe('ai.cost.reconcile', () => {
  test('[F0.8-AC3] stores each UTC day per key, reports the mismatch and the drift gauge per scope', async () => {
    const gauge = vi.spyOn(measure, 'costDrift');
    // 28 December: within 1 % of the recording. 29 December: OpenRouter charged 0.60, we recorded 0.50.
    await calls(REAL, '2026-12-28T10:00:00Z', 50, 0.01024692);
    await calls(REAL, '2026-12-28T11:00:00Z', 8, 0.03125, 'openai/gpt-5.5-mini');
    await calls(REAL, '2026-12-29T10:00:00Z', 25, 0.02);
    // The probe's calls are compared with the ops key, which has no activity: drift, but under the floor.
    await calls(SYNTHETIC, '2026-12-29T10:00:00Z', 1, 0.0005);
    const { fetch, keys } = openRouter();

    await jobs(keys).reconcile();

    // Three days per key; the management key and the key hash are sent, nothing else.
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(fetch.mock.calls.map(([url]) => urlOf(url).search)).toContain(
      `?date=2026-12-29&api_key_hash=${MAIN_HASH}`,
    );
    const { rows } = await owner.query<Record<string, unknown>>(
      `SELECT day::text, scope, model, mismatch FROM ai_cost_reconciliations
        WHERE model IS NULL ORDER BY scope, day`,
    );
    expect(rows).toEqual([
      { day: '2026-12-27', scope: 'ai', model: null, mismatch: false },
      { day: '2026-12-28', scope: 'ai', model: null, mismatch: false },
      { day: '2026-12-29', scope: 'ai', model: null, mismatch: true },
      { day: '2026-12-27', scope: 'ops', model: null, mismatch: false },
      { day: '2026-12-28', scope: 'ops', model: null, mismatch: false },
      { day: '2026-12-29', scope: 'ops', model: null, mismatch: false },
    ]);
    expect(gauge).toHaveBeenCalledWith([
      { scope: 'ai', ratio: expect.closeTo(0.1 / 0.6, 4) as number },
      { scope: 'ops', ratio: 0 },
    ]);
    const warnings = lines().filter(
      ({ msg }) => msg === 'Recorded AI cost drifted from OpenRouter',
    );
    expect(warnings).toEqual([
      expect.objectContaining({ scope: 'ai', model_id: 'total', cost_usd: -0.1 }),
      expect.objectContaining({ scope: 'ai', model_id: 'google/gemini-3.5-flash', cost_usd: -0.1 }),
    ]);
    expect(output).not.toContain('mgmt-test');
  });

  test('a refused key fails the run after trying every day, and leaves the drift gauge as it was', async () => {
    const gauge = vi.spyOn(measure, 'costDrift');
    // Nothing was compared: a gauge of 0 would clear an AiCostDrift that is still firing.
    const { keys } = openRouter({ failWith: () => 403 });
    await expect(jobs(keys).reconcile()).rejects.toThrow(/6 days could not be compared/);
    expect(
      lines().filter(({ msg }) => msg === 'A day could not be compared with OpenRouter'),
    ).toHaveLength(6);
    expect(gauge).not.toHaveBeenCalled();
    expect(output).not.toContain('mgmt-test');
  });

  test('[F0.8-AC3] when only the drifting day fails, its scope keeps its last gauge value; other scopes report', async () => {
    const gauge = vi.spyOn(measure, 'costDrift');
    // 29 December drifts 17 % (as in the test above), but OpenRouter answers 502 for it this time.
    await calls(REAL, '2026-12-29T10:00:00Z', 25, 0.02);
    const { keys } = openRouter({
      failWith: (day, hash) => (day === '2026-12-29' && hash === MAIN_HASH ? 502 : undefined),
    });
    await expect(jobs(keys).reconcile()).rejects.toThrow(/1 days could not be compared/);
    // The other days of `ai` agree, yet `ai` is not reported as 0; `ops` compared every day and is.
    expect(gauge).toHaveBeenCalledTimes(1);
    expect(gauge).toHaveBeenCalledWith([{ scope: 'ops', ratio: 0 }]);
    const { rows } = await owner.query<{ day: string }>(
      `SELECT day::text FROM ai_cost_reconciliations WHERE scope = 'ai' AND model IS NULL ORDER BY day`,
    );
    expect(rows.map(({ day }) => day)).toEqual(['2026-12-27', '2026-12-28']);
  });

  test('without keys there is nothing to compare', async () => {
    const gauge = vi.spyOn(measure, 'costDrift');
    await jobs().reconcile();
    expect(gauge).not.toHaveBeenCalled();
  });
});
