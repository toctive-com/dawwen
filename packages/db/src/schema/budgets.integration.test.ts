// SPDX-License-Identifier: AGPL-3.0-only
// The constraints and defaults of `ai_budgets` (02-architecture §2.11, 03-ai §8.2, T0.8-92). The service that writes the
// rows, with its tenant isolation, is tested in packages/ai budget.integration.test.ts.
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { migrate } from '../migrate.js';

const TENANT = testId(1);
let postgres: TestPostgres;
let client: pg.Client;
let next = 100;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  await client.query(`INSERT INTO tenants (id, name) VALUES ($1, 'a')`, [TENANT]);
}, 120_000);
afterAll(async () => {
  await client?.end();
  await postgres?.stop();
}, CONTAINER_STOP_MS);

/** Inserts a budget of the month with these columns, and returns it. */
async function insert(fields: Record<string, unknown> = {}) {
  const row = { id: testId(next++), tenant_id: TENANT, period_start: '2026-12-01', ...fields };
  const columns = Object.keys(row);
  const values = columns.map((_, n) => `$${n + 1}`).join(', ');
  const { rows } = await client.query<Record<string, unknown>>(
    `INSERT INTO ai_budgets (${columns.join(', ')}) VALUES (${values}) RETURNING *`,
    Object.values(row),
  );
  return rows[0];
}

test('a new row has the defaults of D-026: $50, alerts at 50/80/100 %, 4 escalations a day', async () => {
  const row = await insert({ period_start: '2026-10-01' });
  expect(row).toMatchObject({
    period: 'month',
    scope: 'ai',
    cap_usd: '50.00',
    spent_usd: '0.000000',
    alert_levels: [50, 80, 100],
    state: 'ok',
    escalations_today: 0,
    escalations_day: null,
    escalation_cap: 4,
    non_owner_capture_pct: 10,
  });
});

test('one row per tenant, scope and month', async () => {
  await insert({ period_start: '2026-11-01' });
  await insert({ period_start: '2026-11-01', scope: 'whatsapp', cap_usd: 10 });
  await expect(insert({ period_start: '2026-11-01' })).rejects.toThrow(
    /ai_budgets_tenant_id_scope_period_start_key/,
  );
});

test('updated_at moves on every write', async () => {
  const row = await insert({ period_start: '2026-09-01', updated_at: '2026-01-01T00:00:00Z' });
  const { rows } = await client.query<{ updated_at: Date }>(
    `UPDATE ai_budgets SET spent_usd = 1 WHERE id = $1 RETURNING updated_at`,
    [row?.['id']],
  );
  expect(rows[0]?.updated_at.getTime()).toBeGreaterThan(Date.parse('2026-01-02'));
});

describe('refuses', () => {
  test.each([
    ['a period that does not start on the 1st', { period_start: '2026-08-02' }, 'period_start'],
    ['a negative cap', { period_start: '2026-08-01', cap_usd: -1 }, 'cap_usd'],
    ['a negative spend', { period_start: '2026-08-01', spent_usd: -0.01 }, 'spent_usd'],
    ['an alert level of 0', { period_start: '2026-08-01', alert_levels: [0, 80] }, 'alert_levels'],
    [
      'an alert level over 100',
      { period_start: '2026-08-01', alert_levels: [101] },
      'alert_levels',
    ],
    [
      'escalations without their day',
      { period_start: '2026-08-01', escalations_today: 1 },
      'escalations',
    ],
    [
      'a negative count',
      { period_start: '2026-08-01', escalations_today: -1, escalations_day: '2026-08-02' },
      'escalations',
    ],
    [
      'an escalation cap over 50',
      { period_start: '2026-08-01', escalation_cap: 51 },
      'escalation_cap',
    ],
    [
      'a share over 100 %',
      { period_start: '2026-08-01', non_owner_capture_pct: 101 },
      'non_owner_capture_pct',
    ],
    ['an unknown state', { period_start: '2026-08-01', state: 'over' }, 'budget_state'],
    ['an unknown scope', { period_start: '2026-08-01', scope: 'eval' }, 'spend_scope'],
  ])('%s', async (_, fields, constraint) => {
    await expect(insert(fields)).rejects.toThrow(new RegExp(constraint));
  });
});
