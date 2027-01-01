// SPDX-License-Identifier: AGPL-3.0-only
// The budget service against Postgres (T0.8-92, 03-ai §8.2, §5.8): spend from `ai_usage` into `ai_budgets`, the alerts
// at 50/80/100 %, the escalation counter with the pacing guard, the daily reconciliation and tenant isolation.
import { createDatabase, type Database, migrate } from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { readSnapshot } from '../catalog/store.js';
import { resolveTask } from '../registry/resolve.js';
import { createUsageLog } from '../usage/store.js';
import type { UsageRecord } from '../usage/usage.js';
import { ESCALATION_RULES } from './policy.js';
import {
  BUDGET_ALERT_KIND,
  BUDGET_PACE_KIND,
  claimEscalation,
  readBudget,
  reconcileBudget,
} from './store.js';

const catalog = new Map(readSnapshot().models.map((model) => [model.id, model]));
const { task } = resolveTask('extract.items', {}, { catalog, now: new Date('2026-12-20') });
/** 12:00 in Cairo on 15 December. */
const NOW = new Date('2026-12-15T10:00:00Z');

let postgres: TestPostgres;
let owner: pg.Client;
let app: Database;
let next = 1000;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  app = createDatabase(urls.appUrl, { max: 4, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await Promise.all([app?.close(), owner?.end()]);
  await postgres?.stop();
}, CONTAINER_STOP_MS);

/** A tenant with its owner. */
async function newTenant({ synthetic = false } = {}) {
  const [tenant, user] = [testId(next++), testId(next++)];
  await owner.query(`INSERT INTO tenants (id, name, synthetic) VALUES ($1, 't', $2)`, [
    tenant,
    synthetic,
  ]);
  await owner.query(
    `INSERT INTO users (id, tenant_id, email, display_name, locale, timezone, role)
      VALUES ($1, $2, 'mona@example.com', 'منى', 'ar', 'Africa/Cairo', 'owner')`,
    [user, tenant],
  );
  return { tenant, user };
}

const call = (tenantId: string, costUsd: number | null): UsageRecord => ({
  id: testId(next++),
  tenantId,
  userId: null,
  subject: null,
  task,
  inputTokens: 10,
  cachedTokens: null,
  cacheWriteTokens: null,
  outputTokens: 1,
  reasoningTokens: null,
  audioSeconds: null,
  chars: null,
  costUsd,
  costSource: costUsd === null ? null : 'provider_reported',
  servedModel: task.models[0] ?? null,
  servedProvider: 'Test',
  generationId: null,
  fallbackDepth: 0,
  latencyMs: 1000,
  ttftMs: null,
  deadlineMs: 30_000,
  hedged: false,
  zdr: false,
  thirdParty: false,
  escalation: null,
  status: 'done',
  errorCode: null,
});

const budgets = async (tenant: string) =>
  (
    await owner.query<Record<string, unknown>>(
      `SELECT scope, period_start::text, cap_usd::float, spent_usd::float, state, alert_levels
         FROM ai_budgets WHERE tenant_id = $1 ORDER BY period_start`,
      [tenant],
    )
  ).rows;
const alerts = async (tenant: string) =>
  (
    await owner.query<{ payload: { level: number; scope: string }; user_id: string }>(
      `SELECT payload, user_id FROM notifications WHERE tenant_id = $1 AND kind = $2
         ORDER BY (payload->>'level')::int`,
      [tenant, BUDGET_ALERT_KIND],
    )
  ).rows;
/** Moves the usage rows of a tenant to these Cairo-noon days, in order. */
async function spreadUsage(tenant: string, days: string[]) {
  const { rows } = await owner.query<{ id: string }>(
    `SELECT id FROM ai_usage WHERE tenant_id = $1 ORDER BY id`,
    [tenant],
  );
  for (const [index, row] of rows.entries()) {
    await owner.query(`UPDATE ai_usage SET created_at = $1 WHERE id = $2`, [
      `${days[index]}T10:00:00Z`,
      row.id,
    ]);
  }
}

describe('spend', () => {
  test('[F0.8-AC4] each cost adds to the $50 budget of the month; 80 % alerts once, 100 % caps', async () => {
    const { tenant, user } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    await log.record(call(tenant, 20));
    expect(await budgets(tenant)).toEqual([
      {
        scope: 'ai',
        period_start: '2026-12-01',
        cap_usd: 50,
        spent_usd: 20,
        state: 'ok',
        alert_levels: [50, 80, 100],
      },
    ]);
    await log.record(call(tenant, null));
    await log.record(call(tenant, 5));
    await log.record(call(tenant, 15));
    expect(await budgets(tenant)).toMatchObject([{ spent_usd: 40, state: 'degraded' }]);
    await log.record(call(tenant, 1));
    expect((await alerts(tenant)).map(({ payload }) => payload.level)).toEqual([50, 80]);
    await log.record(call(tenant, 10));
    expect(await budgets(tenant)).toMatchObject([{ spent_usd: 51, state: 'capped' }]);
    const sent = await alerts(tenant);
    expect(sent.map(({ user_id, payload }) => [user_id, payload.scope, payload.level])).toEqual([
      [user, 'ai', 50],
      [user, 'ai', 80],
      [user, 'ai', 100],
    ]);
    // The budget agrees with the usage rows.
    const { rows } = await owner.query<{ sum: number }>(
      `SELECT sum(cost_usd)::float AS sum FROM ai_usage WHERE tenant_id = $1`,
      [tenant],
    );
    expect(rows[0]?.sum).toBe(51);
  });

  test('a cost that arrives later is added once', async () => {
    const { tenant } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    const record = call(tenant, null);
    await log.record(record);
    const late = {
      servedModel: null,
      servedProvider: null,
      inputTokens: 1,
      cachedTokens: null,
      outputTokens: 1,
      reasoningTokens: null,
      costUsd: 0.25,
    };
    await log.complete(tenant, record.id, late);
    await log.complete(tenant, record.id, late);
    expect(await budgets(tenant)).toMatchObject([{ spent_usd: 0.25 }]);
  });

  test('calls at the same time all count', async () => {
    const { tenant } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    await Promise.all(Array.from({ length: 12 }, () => log.record(call(tenant, 0.5))));
    expect(await budgets(tenant)).toMatchObject([{ spent_usd: 6 }]);
  });

  test('a synthetic tenant spends from its $10 ops budget, never from an AI one', async () => {
    const { tenant } = await newTenant({ synthetic: true });
    await createUsageLog(app, { clock: () => NOW }).record(call(tenant, 8));
    expect(await budgets(tenant)).toEqual([
      expect.objectContaining({ scope: 'ops', cap_usd: 10, spent_usd: 8, state: 'degraded' }),
    ]);
    expect((await alerts(tenant)).map(({ payload }) => payload)).toEqual([
      expect.objectContaining({ scope: 'ops', level: 80 }),
    ]);
  });

  test('a new month starts at 0 with the cap and limits that the owner set', async () => {
    const { tenant } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    await log.record(call(tenant, 30));
    await owner.query(
      `UPDATE ai_budgets SET cap_usd = 70, escalation_cap = 6, alert_levels = '{80}' WHERE tenant_id = $1`,
      [tenant],
    );
    // 00:30 on 1 January in Cairo is still 31 December in UTC.
    const january = new Date('2026-12-31T22:30:00Z');
    await createUsageLog(app, { clock: () => january }).record(call(tenant, 1));
    expect(await budgets(tenant)).toMatchObject([
      { period_start: '2026-12-01', spent_usd: 30 },
      { period_start: '2027-01-01', cap_usd: 70, spent_usd: 1, state: 'ok', alert_levels: [80] },
    ]);
    expect(await readBudget(app, tenant, { now: january })).toMatchObject({ escalationCap: 6 });
  });
});

describe('escalations', () => {
  test('claims at the same time still grant at most 4 a day', async () => {
    const { tenant } = await newTenant();
    const grants = await Promise.all(
      Array.from({ length: 10 }, (_, n) =>
        claimEscalation(app, tenant, ((n % 5) + 1) as 1 | 2 | 3 | 4 | 5, { now: NOW }),
      ),
    );
    expect(grants.filter(({ granted }) => granted)).toHaveLength(4);
    expect(grants.filter(({ granted }) => !granted)).toEqual(
      Array.from({ length: 6 }, () => ({ granted: false, reason: 'daily_cap', used: 4, cap: 4 })),
    );
    expect((await readBudget(app, tenant, { now: NOW })).escalationsToday).toBe(4);
  });

  test('a synthetic tenant escalates from 80 % of its ops budget, and not at its cap', async () => {
    const { tenant } = await newTenant({ synthetic: true });
    const log = createUsageLog(app, { clock: () => NOW });
    await log.record(call(tenant, 8.5));
    // Today's spend does not trip the pacing guard.
    expect(await claimEscalation(app, tenant, ESCALATION_RULES.planning, { now: NOW })).toEqual({
      granted: true,
      used: 1,
      cap: 4,
    });
    await log.record(call(tenant, 2));
    expect(
      await claimEscalation(app, tenant, ESCALATION_RULES.planning, { now: NOW }),
    ).toMatchObject({
      granted: false,
      reason: 'capped',
    });
  });

  test('at most 4 a day over all rules; the next Cairo day starts again', async () => {
    const { tenant } = await newTenant();
    const rules = [1, 2, 3, 5, 4] as const;
    const grants = [];
    for (const rule of rules) grants.push(await claimEscalation(app, tenant, rule, { now: NOW }));
    expect(grants).toEqual([
      { granted: true, used: 1, cap: 4 },
      { granted: true, used: 2, cap: 4 },
      { granted: true, used: 3, cap: 4 },
      { granted: true, used: 4, cap: 4 },
      { granted: false, reason: 'daily_cap', used: 4, cap: 4 },
    ]);
    // 00:30 on the 16th in Cairo.
    const tomorrow = new Date('2026-12-15T22:30:00Z');
    expect(await claimEscalation(app, tenant, 3, { now: tomorrow })).toEqual({
      granted: true,
      used: 1,
      cap: 4,
    });
    expect(await readBudget(app, tenant, { now: tomorrow })).toMatchObject({ escalationsToday: 1 });
  });

  test('from 80 % only an explicit request escalates, and none at the cap', async () => {
    const { tenant } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    await log.record(call(tenant, 1));
    await spreadUsage(tenant, ['2026-12-01']);
    await log.record(call(tenant, 39));
    // Today's spend does not trip the pacing guard before the day ends.
    await spreadUsage(tenant, ['2026-12-01', '2026-12-15']);
    expect(
      await claimEscalation(app, tenant, ESCALATION_RULES.planning, { now: NOW }),
    ).toMatchObject({
      granted: false,
      reason: 'degraded',
    });
    expect(
      await claimEscalation(app, tenant, ESCALATION_RULES.explicitRequest, { now: NOW }),
    ).toMatchObject({ granted: true, used: 1 });
    await log.record(call(tenant, 10));
    expect(
      await claimEscalation(app, tenant, ESCALATION_RULES.explicitRequest, { now: NOW }),
    ).toMatchObject({ granted: false, reason: 'capped' });
  });

  test('the pacing guard halves the limit while the month runs ahead of the cap', async () => {
    const { tenant } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    // Pace in December: 50 × d/31 × 1.2. $3 a day is over it from the 1st.
    for (let day = 0; day < 3; day++) await log.record(call(tenant, 3));
    await spreadUsage(tenant, ['2026-12-12', '2026-12-13', '2026-12-14']);
    // Before the 12th the month was empty; the 12th ends at $3 (pace $23.2), on pace.
    expect((await readBudget(app, tenant, { now: NOW })).pace).toEqual({ cap: 4, daysOver: 0 });

    const { tenant: fast } = await newTenant();
    const fastLog = createUsageLog(app, { clock: () => NOW });
    for (let day = 0; day < 3; day++) await fastLog.record(call(fast, 3));
    await spreadUsage(fast, ['2026-12-01', '2026-12-02', '2026-12-03']);
    const on = (day: number) => new Date(`2026-12-0${day}T10:00:00Z`);
    expect((await readBudget(app, fast, { now: on(2) })).pace).toEqual({ cap: 2, daysOver: 1 });
    expect((await readBudget(app, fast, { now: on(4) })).pace).toEqual({ cap: 1, daysOver: 3 });
    expect(await claimEscalation(app, fast, 1, { now: on(4) })).toEqual({
      granted: true,
      used: 1,
      cap: 1,
    });
    expect(await claimEscalation(app, fast, 3, { now: on(4) })).toMatchObject({
      granted: false,
      reason: 'daily_cap',
    });
    // By the 8th the month is back under the line ($9 ≤ 50 × 7/31 × 1.2): the full limit again.
    expect((await readBudget(app, fast, { now: on(8) })).pace).toEqual({ cap: 4, daysOver: 0 });
  });
});

describe('reconciliation', () => {
  test('tells the owner once when the pacing guard trips', async () => {
    const { tenant } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    for (let day = 0; day < 2; day++) await log.record(call(tenant, 3));
    await spreadUsage(tenant, ['2026-12-01', '2026-12-02']);
    const notes = async () =>
      (
        await owner.query<{ payload: Record<string, unknown> }>(
          `SELECT payload FROM notifications WHERE tenant_id = $1 AND kind = $2`,
          [tenant, BUDGET_PACE_KIND],
        )
      ).rows.map(({ payload }) => payload);
    await reconcileBudget(app, tenant, { now: new Date('2026-12-02T10:00:00Z') });
    await reconcileBudget(app, tenant, { now: new Date('2026-12-03T10:00:00Z') });
    expect(await notes()).toEqual([{ scope: 'ai', since: '2026-12-01', escalation_cap: 2 }]);
    // Back on pace by the 5th: no new note.
    await reconcileBudget(app, tenant, { now: new Date('2026-12-05T10:00:00Z') });
    expect(await notes()).toHaveLength(1);
  });

  test('sets the spend and the state to the sum of ai_usage, and alerts on the way up', async () => {
    const { tenant } = await newTenant();
    const log = createUsageLog(app, { clock: () => NOW });
    await log.record(call(tenant, 10));
    await spreadUsage(tenant, ['2026-12-10']);
    // A cost that reached the usage table without the budget, such as one written before T0.8-92.
    await owner.query(
      `INSERT INTO ai_usage (id, tenant_id, task_key, config_hash, prompt_version, requested_chain, cost_usd,
          cost_source, latency_ms, zdr, third_party, status, created_at)
        VALUES ($1, $2, 'extract.items', 'c', 'v', '{m}', 32, 'provider_reported', 1, false, false, 'done',
          '2026-12-11T10:00:00Z')`,
      [testId(next++), tenant],
    );
    const changes = await reconcileBudget(app, tenant, { now: NOW });
    expect(changes).toEqual([
      expect.objectContaining({
        periodStart: '2026-12-01',
        beforeUsd: 10,
        afterUsd: 42,
        state: 'degraded',
        alerts: [50, 80],
      }),
    ]);
    expect(await budgets(tenant)).toMatchObject([{ spent_usd: 42, state: 'degraded' }]);
    expect((await alerts(tenant)).map(({ payload }) => payload.level)).toEqual([50, 80]);
    // Again: nothing changes and nobody is told twice.
    expect(await reconcileBudget(app, tenant, { now: NOW })).toEqual([
      expect.objectContaining({ beforeUsd: 42, afterUsd: 42, alerts: [] }),
    ]);
  });

  test('in the first days of a month the last one is reconciled too', async () => {
    const { tenant } = await newTenant();
    await createUsageLog(app, { clock: () => NOW }).record(call(tenant, 2));
    await spreadUsage(tenant, ['2026-12-31']);
    // A late cost on the last evening of December, after the budget was summed.
    await owner.query(`UPDATE ai_budgets SET spent_usd = 1 WHERE tenant_id = $1`, [tenant]);
    const changes = await reconcileBudget(app, tenant, { now: new Date('2027-01-02T10:00:00Z') });
    expect(changes.map(({ periodStart, afterUsd }) => [periodStart, afterUsd])).toEqual([
      ['2026-12-01', 2],
      ['2027-01-01', 0],
    ]);
  });
});

describe('tenant isolation', () => {
  test('a tenant reads and changes only its own budgets', async () => {
    const a = await newTenant();
    const b = await newTenant();
    await createUsageLog(app, { clock: () => NOW }).record(call(b.tenant, 5));
    const seen = await app.withTenant({ tenantId: a.tenant }, async (tx) => {
      const rows = await tx.execute(sql`SELECT tenant_id FROM ai_budgets`);
      const changed = await tx.execute(sql`UPDATE ai_budgets SET spent_usd = 0 RETURNING id`);
      return { rows: rows.rows, changed: changed.rows };
    });
    expect(seen).toEqual({ rows: [], changed: [] });
    await expect(
      app.withTenant({ tenantId: a.tenant }, (tx) =>
        tx.execute(
          sql`INSERT INTO ai_budgets (id, tenant_id, period_start) VALUES (${testId(next++)}, ${b.tenant}, '2026-11-01')`,
        ),
      ),
    ).rejects.toThrow(/42501/);
    expect(await budgets(b.tenant)).toMatchObject([{ spent_usd: 5 }]);
    // B's spend is not A's.
    expect(await readBudget(app, a.tenant, { now: NOW })).toMatchObject({
      spentUsd: 0,
      state: 'ok',
    });
  });
});
